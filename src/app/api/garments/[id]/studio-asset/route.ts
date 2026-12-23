import crypto from "node:crypto";
import sharp from "sharp";
import { NextResponse } from "next/server";
import { recordAiUsage } from "@/lib/ai/usage";
import { requireUser } from "@/lib/auth/guard";
import { getPuterImageModel } from "@/lib/auth/types";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { MAX_UPLOAD_BYTES } from "@/lib/domain/constants";
import { serializeGarment } from "@/lib/domain/schemas";
import { refreshOutfitsForGarment } from "@/lib/outfit/preview";
import { getStorageService } from "@/lib/storage";

/**
 * Mode A (Zero-Budget Puter.js Client Flow):
 * Receives the client-processed transparent studio PNG from Puter.js, validates via sharp,
 * stores under `{userId}/studio/...`, updates `studioImageUrl` + `activeImageUrl` +
 * `assetTier: "AI_STUDIO_PUTER"`, and refreshes linked outfit previews.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const { id } = await context.params;
  const existing = await prisma.garment.findFirst({
    where: { id, userId: auth.user.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Garment not found." }, { status: 404 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data with file." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json({ error: "Studio PNG file is required." }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "File exceeds 15 MB limit." }, { status: 400 });
  }

  const rawBuf = Buffer.from(await file.arrayBuffer());
  let verifiedPng: Buffer;
  try {
    const meta = await sharp(rawBuf).metadata();
    if (!meta.format || !["png", "webp", "jpeg"].includes(meta.format)) {
      return NextResponse.json({ error: "Unsupported studio asset format." }, { status: 400 });
    }
    verifiedPng = await sharp(rawBuf)
      .rotate()
      .ensureAlpha()
      .resize(1024, 1024, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
  } catch {
    return NextResponse.json({ error: "Invalid studio image payload." }, { status: 400 });
  }

  const storage = getStorageService();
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
      assetTier: "AI_STUDIO_PUTER",
      processingStatus: "READY",
      processingError: null,
    },
  });

  if (oldStudioUrl && oldStudioUrl !== studioImageUrl) {
    await storage.deleteByUrl(oldStudioUrl, auth.user.id).catch(() => {});
  }

  await recordAiUsage({
    userId: auth.user.id,
    kind: "PUTER_REMAKE",
    model: getPuterImageModel(),
    units: 1,
    isMock: false,
    garmentId: existing.id,
  });

  await refreshOutfitsForGarment(existing.id);

  return NextResponse.json({ garment: serializeGarment(updated) });
}
