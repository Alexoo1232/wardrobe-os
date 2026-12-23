import crypto from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { getCanonicalHex, normalizeColorName } from "@/lib/domain/colors";
import { MAX_BATCH_FILES, MAX_UPLOAD_BYTES } from "@/lib/domain/constants";
import { serializeGarment } from "@/lib/domain/schemas";
import { getQueue } from "@/lib/queue/worker";
import { getStorageService, parseMediaUrl } from "@/lib/storage";

const ALLOWED_SHARP_FORMATS = new Set(["jpeg", "png", "webp", "avif", "heif", "gif", "tiff"]);

const PresignedCommitSchema = z.object({
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120).optional(),
        originalImageUrl: z.string().startsWith("/api/media/"),
        cutoutImageUrl: z.string().startsWith("/api/media/").nullable().optional(),
        primaryColor: z.string().trim().max(40).optional(),
        assetTier: z.enum(["RAW", "FREE_CUTOUT"]).default("FREE_CUTOUT"),
        autoTag: z.boolean().default(true),
      })
    )
    .min(1)
    .max(MAX_BATCH_FILES),
});

function formatToExt(format: string | undefined): string {
  switch (format) {
    case "png":
      return "png";
    case "webp":
      return "webp";
    case "avif":
      return "avif";
    case "heif":
      return "jpg";
    default:
      return "jpg";
  }
}

function cleanNameFromFile(originalName: string): string {
  const base = path.basename(originalName, path.extname(originalName));
  const cleaned = base.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || /^img\s*\d+$/i.test(cleaned) || /^image$/i.test(cleaned)) {
    return "Untitled Garment";
  }
  return cleaned.slice(0, 100);
}

function canAutoTag(): boolean {
  return process.env.AI_MOCK_MODE === "true" || Boolean(process.env.GEMINI_API_KEY?.trim());
}

/**
 * Handles both:
 * 1) Direct-to-R2/S3 presigned JSON commit (`Content-Type: application/json`)
 * 2) Local multipart upload (`multipart/form-data`) with `files` (originals) + optional `cutouts` (browser RGBA PNGs)
 */
export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const userId = auth.user.id;
  const contentType = request.headers.get("content-type") ?? "";
  const storage = getStorageService();
  const queue = getQueue();
  const autoTagAvailable = canAutoTag();

  // Path A: JSON commit after direct-to-R2/S3 presigned PUTs
  if (contentType.includes("application/json")) {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = PresignedCommitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map((i) => i.message).join("; ") },
        { status: 400 }
      );
    }

    const created = [];
    for (const item of parsed.data.items) {
      const origParsed = parseMediaUrl(item.originalImageUrl);
      if (!origParsed || origParsed.userId !== userId) {
        return NextResponse.json({ error: "Forbidden media ownership." }, { status: 403 });
      }
      if (item.cutoutImageUrl) {
        const cutParsed = parseMediaUrl(item.cutoutImageUrl);
        if (!cutParsed || cutParsed.userId !== userId) {
          return NextResponse.json({ error: "Forbidden cutout ownership." }, { status: 403 });
        }
      }

      const color = normalizeColorName(item.primaryColor ?? "BLACK");
      const activeImageUrl = item.cutoutImageUrl ?? item.originalImageUrl;
      const shouldTag = item.autoTag && autoTagAvailable;

      const garment = await prisma.garment.create({
        data: {
          userId,
          name: item.name ?? "Untitled Garment",
          category: "TOP",
          subcategory: null,
          primaryColor: color,
          colorHex: getCanonicalHex(color),
          secondaryColors: "[]",
          seasons: JSON.stringify(["SPRING", "SUMMER", "AUTUMN", "WINTER"]),
          formality: "CASUAL",
          material: null,
          brand: null,
          tags: "[]",
          notes: null,
          originalImageUrl: item.originalImageUrl,
          cutoutImageUrl: item.cutoutImageUrl ?? null,
          studioImageUrl: null,
          activeImageUrl,
          assetTier: item.cutoutImageUrl ? "FREE_CUTOUT" : item.assetTier,
          processingStatus: shouldTag ? "TAGGING" : "READY",
          processingError: null,
          isArchived: false,
        },
      });
      if (shouldTag) queue.enqueueTag(garment.id);
      created.push(serializeGarment(garment));
    }

    return NextResponse.json({ created, errors: [] }, { status: 201 });
  }

  // Path B: Multipart upload (local storage or direct fallback)
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data or JSON upload." }, { status: 400 });
  }

  const rawFiles = formData.getAll("files");
  const singleFile = formData.get("file");
  const candidates = [...rawFiles, ...(singleFile ? [singleFile] : [])].filter(
    (entry): entry is File => entry instanceof File
  );
  const rawCutouts = formData.getAll("cutouts");
  const rawColors = formData.getAll("colors").map((v) => String(v));
  const rawTiers = formData.getAll("assetTiers").map((v) => String(v));
  const wantAutoTag = formData.get("autoTag") !== "false" && autoTagAvailable;

  if (candidates.length === 0) {
    return NextResponse.json({ error: "No image files provided." }, { status: 400 });
  }
  if (candidates.length > MAX_BATCH_FILES) {
    return NextResponse.json(
      { error: `Maximum ${MAX_BATCH_FILES} files per upload batch.` },
      { status: 400 }
    );
  }

  const created = [];
  const errors: Array<{ filename: string; error: string }> = [];

  for (let i = 0; i < candidates.length; i++) {
    const file = candidates[i];
    const filename = file.name || "garment-photo";
    if (file.size <= 0) {
      errors.push({ filename, error: "File is empty." });
      continue;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      errors.push({ filename, error: "File exceeds 15 MB limit." });
      continue;
    }

    const inputBuffer = Buffer.from(await file.arrayBuffer());
    const isHeic = /heic|heif/i.test(filename) || /heic|heif/i.test(file.type);

    let normalizedBuffer: Buffer;
    let ext: string;
    let rawHeicPassthrough = false;

    try {
      const meta = await sharp(inputBuffer).metadata();
      if (!meta.format || !ALLOWED_SHARP_FORMATS.has(meta.format)) {
        errors.push({
          filename,
          error: `Unsupported image format (${meta.format ?? "unknown"}). Upload JPEG, PNG, WebP, or HEIC.`,
        });
        continue;
      }

      const pipeline = sharp(inputBuffer)
        .rotate()
        .resize(2048, 2048, { fit: "inside", withoutEnlargement: true });

      if (meta.format === "png") {
        normalizedBuffer = await pipeline.png().toBuffer();
        ext = "png";
      } else if (meta.format === "webp") {
        normalizedBuffer = await pipeline.webp({ quality: 90 }).toBuffer();
        ext = "webp";
      } else {
        normalizedBuffer = await pipeline.jpeg({ quality: 90 }).toBuffer();
        ext = formatToExt(meta.format);
      }
    } catch (err) {
      if (isHeic) {
        // Store raw HEIC gracefully with RAW tier instead of crashing
        normalizedBuffer = inputBuffer;
        ext = filename.toLowerCase().endsWith(".heif") ? "heif" : "heic";
        rawHeicPassthrough = true;
      } else {
        errors.push({
          filename,
          error: `Invalid or corrupted image file: ${err instanceof Error ? err.message : "decode failed"}`,
        });
        continue;
      }
    }

    const fileId = crypto.randomUUID();
    const originalImageUrl = await storage.save(
      userId,
      "originals",
      `${fileId}.${ext}`,
      normalizedBuffer
    );

    // Optional browser-computed transparent 1024x1024 RGBA cutout PNG
    let cutoutImageUrl: string | null = null;
    const maybeCutout = rawCutouts[i];
    if (maybeCutout instanceof File && maybeCutout.size > 0 && maybeCutout.size <= MAX_UPLOAD_BYTES) {
      try {
        const cutBuf = Buffer.from(await maybeCutout.arrayBuffer());
        const cutMeta = await sharp(cutBuf).metadata();
        if (cutMeta.format === "png" || cutMeta.format === "webp") {
          const verifiedPng = await sharp(cutBuf).ensureAlpha().png().toBuffer();
          cutoutImageUrl = await storage.save(userId, "cutouts", `${fileId}.png`, verifiedPng);
        }
      } catch {
        // Ignore invalid cutout and fall back to original
      }
    }

    const assetTier = cutoutImageUrl
      ? "FREE_CUTOUT"
      : rawHeicPassthrough || rawTiers[i] === "RAW"
      ? "RAW"
      : "RAW";
    const activeImageUrl = cutoutImageUrl ?? originalImageUrl;
    const detectedColor = normalizeColorName(rawColors[i] || "BLACK");
    const shouldTag = wantAutoTag && !rawHeicPassthrough;

    const garment = await prisma.garment.create({
      data: {
        userId,
        name: cleanNameFromFile(filename),
        category: "TOP",
        subcategory: null,
        primaryColor: detectedColor,
        colorHex: getCanonicalHex(detectedColor),
        secondaryColors: "[]",
        seasons: JSON.stringify(["SPRING", "SUMMER", "AUTUMN", "WINTER"]),
        formality: "CASUAL",
        material: null,
        brand: null,
        tags: "[]",
        notes: null,
        originalImageUrl,
        cutoutImageUrl,
        studioImageUrl: null,
        activeImageUrl,
        assetTier,
        processingStatus: shouldTag ? "TAGGING" : "READY",
        processingError: null,
        isArchived: false,
      },
    });

    if (shouldTag) {
      queue.enqueueTag(garment.id);
    }
    created.push(serializeGarment(garment));
  }

  const statusCode = created.length > 0 ? 201 : 400;
  return NextResponse.json({ created, errors }, { status: statusCode });
}
