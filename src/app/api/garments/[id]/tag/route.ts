import { NextResponse } from "next/server";
import { isMockAiMode } from "@/lib/ai";
import { getGarmentTagger } from "@/lib/ai/registry";
import { recordAiUsage } from "@/lib/ai/usage";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { serializeGarment, serializeJsonArray } from "@/lib/domain/schemas";
import { checkRateLimit } from "@/lib/rateLimit";
import { getMimeTypeFromFilename, getStorageService } from "@/lib/storage";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const rl = await checkRateLimit({
    namespace: "garment-tag",
    identifier: auth.user.id,
    limit: 30,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached for auto-tagging. Retry in ${rl.retryAfterSeconds}s.` },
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

  if (!isMockAiMode() && !process.env.GEMINI_API_KEY?.trim()) {
    return NextResponse.json(
      { error: "AI auto-tagging is unavailable (GEMINI_API_KEY is not configured). Edit metadata manually." },
      { status: 503 }
    );
  }

  const storage = getStorageService();
  const imgUrl = existing.activeImageUrl || existing.cutoutImageUrl || existing.originalImageUrl;
  const bytes = await storage.readByUrl(imgUrl, auth.user.id);
  if (!bytes) {
    return NextResponse.json({ error: "Garment image file could not be read." }, { status: 404 });
  }

  await prisma.garment.update({
    where: { id: existing.id },
    data: { processingStatus: "TAGGING", processingError: null },
  });

  try {
    const tags = await getGarmentTagger().tag({
      imageBuffer: bytes,
      mimeType: getMimeTypeFromFilename(imgUrl),
      filenameHint: existing.name,
    });

    await recordAiUsage({
      userId: auth.user.id,
      kind: "TAG",
      model: process.env.AI_TEXT_MODEL?.trim() || "gemini-helium",
      units: 1,
      isMock: isMockAiMode(),
      garmentId: existing.id,
    });

    const updated = await prisma.garment.update({
      where: { id: existing.id },
      data: {
        name: tags.name,
        category: tags.category,
        subcategory: tags.subcategory ?? null,
        primaryColor: tags.primaryColor,
        colorHex: tags.colorHex,
        secondaryColors: serializeJsonArray(tags.secondaryColors),
        seasons: serializeJsonArray(tags.seasons),
        formality: tags.formality,
        material: tags.material ?? null,
        brand: tags.brand ?? null,
        tags: serializeJsonArray(tags.tags),
        processingStatus: "READY",
        processingError: null,
      },
    });

    return NextResponse.json({ garment: serializeGarment(updated) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.garment.update({
      where: { id: existing.id },
      data: { processingStatus: "READY", processingError: msg.slice(0, 400) },
    });
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
