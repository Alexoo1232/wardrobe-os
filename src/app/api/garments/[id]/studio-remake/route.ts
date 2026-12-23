import crypto from "node:crypto";
import sharp from "sharp";
import { NextResponse } from "next/server";
import { isMockAiMode } from "@/lib/ai";
import { getStudioRemakeProvider } from "@/lib/ai/registry";
import { recordAiUsage } from "@/lib/ai/usage";
import { requireUser } from "@/lib/auth/guard";
import { getRemakeCreditCost, getStudioRemakeMode } from "@/lib/auth/types";
import { refundCreditsForFailedRemake, spendCreditsForRemake } from "@/lib/billing/credits";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { serializeGarment, StudioRemakeRequestSchema } from "@/lib/domain/schemas";
import { refreshOutfitsForGarment } from "@/lib/outfit/preview";
import { checkRateLimit } from "@/lib/rateLimit";
import { getMimeTypeFromFilename, getStorageService } from "@/lib/storage";

/**
 * Mode B (Monetized Credits Server Flow):
 * Atomically reserves credits BEFORE calling the AI provider (`NanoBanana3Provider` / `Flux2KleinProvider`),
 * persists the studio PNG under `{userId}/studio/...`, refreshes linked outfits,
 * and auto-refunds credits + writes a `REFUND_FAILED_REMAKE` ledger entry if anything fails.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const mode = getStudioRemakeMode();
  if (mode === "puter") {
    return NextResponse.json(
      {
        error:
          "Server credit remake is disabled while NEXT_PUBLIC_STUDIO_REMAKE_MODE=puter. Use Puter.js client remake or switch mode to 'credits'/'hybrid'.",
      },
      { status: 400 }
    );
  }

  const rl = await checkRateLimit({
    namespace: "studio-remake",
    identifier: auth.user.id,
    limit: 15,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Try again in ${rl.retryAfterSeconds}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const { id } = await context.params;
  const existing = await prisma.garment.findFirst({
    where: { id, userId: auth.user.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Garment not found." }, { status: 404 });
  }

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = StudioRemakeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const storage = getStorageService();
  const originalBytes = await storage.readByUrl(existing.originalImageUrl, auth.user.id);
  if (!originalBytes) {
    return NextResponse.json({ error: "Original garment image not found in storage." }, { status: 404 });
  }

  const provider = getStudioRemakeProvider();
  const cost = getRemakeCreditCost();

  // 1. Atomic reserve-before-call credit deduction
  const reservation = await spendCreditsForRemake({
    userId: auth.user.id,
    garmentId: existing.id,
    cost,
    provider: provider.name,
  });

  if (!reservation.ok) {
    return NextResponse.json(
      {
        code: "INSUFFICIENT_CREDITS",
        error: "Insufficient studio credits. Purchase a credit pack to continue.",
        creditBalance: reservation.currentBalance,
      },
      { status: 402 }
    );
  }

  await prisma.garment.update({
    where: { id: existing.id },
    data: { processingStatus: "REMAKING", processingError: null },
  });

  try {
    const result = await provider.remake({
      imageBuffer: originalBytes,
      mimeType: getMimeTypeFromFilename(existing.originalImageUrl),
      category: existing.category,
      hint: parsed.data.hint,
      name: existing.name,
    });

    // Magic-byte verification via sharp
    const verifiedPng = await sharp(result.buffer).ensureAlpha().png().toBuffer();
    const oldStudioUrl = existing.studioImageUrl;
    const studioImageUrl = await storage.save(
      auth.user.id,
      "studio",
      `${existing.id}-${crypto.randomUUID().slice(0, 8)}.png`,
      verifiedPng
    );

    const updated = await prisma.garment.update({
      where: { id: existing.id },
      data: {
        studioImageUrl,
        activeImageUrl: studioImageUrl,
        assetTier: "AI_STUDIO_CREDITS",
        processingStatus: "READY",
        processingError: null,
      },
    });

    if (oldStudioUrl && oldStudioUrl !== studioImageUrl) {
      await storage.deleteByUrl(oldStudioUrl, auth.user.id).catch(() => {});
    }

    await recordAiUsage({
      userId: auth.user.id,
      kind: "IMAGE_STANDARD",
      model: result.provider,
      units: 1,
      isMock: isMockAiMode(),
      garmentId: existing.id,
    });

    await refreshOutfitsForGarment(existing.id);

    return NextResponse.json({
      garment: serializeGarment(updated),
      creditBalance: reservation.newBalance,
      provider: result.provider,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const refundedBalance = await refundCreditsForFailedRemake({
      userId: auth.user.id,
      garmentId: existing.id,
      cost,
      provider: provider.name,
    });

    await prisma.garment
      .update({
        where: { id: existing.id },
        data: {
          processingStatus: "READY",
          processingError: `Studio remake failed (credit refunded): ${message.slice(0, 350)}`,
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        error: message,
        refunded: true,
        creditBalance: refundedBalance,
      },
      { status: 502 }
    );
  }
}
