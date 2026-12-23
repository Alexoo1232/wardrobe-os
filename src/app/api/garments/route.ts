import crypto from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireApiAuth } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import {
  ACTIVE_PROCESSING_STATUSES,
  GARMENT_CATEGORIES,
  MAX_BATCH_FILES,
  MAX_UPLOAD_BYTES,
} from "@/lib/domain/constants";
import { getCanonicalHex, normalizeColorName } from "@/lib/domain/colors";
import { parseJsonArray, serializeGarment } from "@/lib/domain/schemas";
import { getQueue } from "@/lib/queue/worker";
import { getStorageService } from "@/lib/storage";

const ALLOWED_SHARP_FORMATS = new Set(["jpeg", "png", "webp", "avif", "heif", "gif", "tiff"]);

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

export async function GET(request: Request): Promise<NextResponse> {
  const authError = await requireApiAuth(request);
  if (authError) return authError;
  await ensureSqlitePragmas();

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
  const category = searchParams.get("category")?.trim().toUpperCase() ?? "";
  const season = searchParams.get("season")?.trim().toUpperCase() ?? "";
  const formality = searchParams.get("formality")?.trim().toUpperCase() ?? "";
  const color = searchParams.get("color")?.trim() ?? "";
  const status = searchParams.get("status")?.trim().toUpperCase() ?? "";
  const archivedParam = searchParams.get("archived")?.trim().toLowerCase() ?? "false";
  const sort = searchParams.get("sort")?.trim().toLowerCase() ?? "newest";

  const where: Prisma.GarmentWhereInput = {};
  if (archivedParam === "true") where.isArchived = true;
  else if (archivedParam !== "all") where.isArchived = false;

  if (category && category !== "ALL") where.category = category;
  if (formality && formality !== "ALL") where.formality = formality;
  if (color && color !== "ALL") where.primaryColor = normalizeColorName(color);
  if (status && status !== "ALL") where.processingStatus = status;

  let orderBy: Prisma.GarmentOrderByWithRelationInput = { createdAt: "desc" };
  if (sort === "oldest") orderBy = { createdAt: "asc" };
  else if (sort === "name") orderBy = { name: "asc" };
  else if (sort === "category") orderBy = { category: "asc" };

  const [allNonArchived, rows, activeJobsCount] = await Promise.all([
    prisma.garment.findMany({
      where: { isArchived: false },
      select: { category: true },
    }),
    prisma.garment.findMany({ where, orderBy }),
    prisma.garment.count({
      where: { processingStatus: { in: [...ACTIVE_PROCESSING_STATUSES] } },
    }),
  ]);

  const countsByCategory: Record<string, number> = { ALL: allNonArchived.length };
  for (const cat of GARMENT_CATEGORIES) countsByCategory[cat] = 0;
  for (const r of allNonArchived) {
    countsByCategory[r.category] = (countsByCategory[r.category] ?? 0) + 1;
  }

  let filtered = rows;
  if (season && season !== "ALL") {
    filtered = filtered.filter((g) => parseJsonArray(g.seasons).includes(season));
  }
  if (q) {
    filtered = filtered.filter((g) => {
      const haystack = [
        g.name,
        g.category,
        g.subcategory ?? "",
        g.primaryColor,
        g.brand ?? "",
        g.material ?? "",
        g.notes ?? "",
        ...parseJsonArray(g.tags),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  return NextResponse.json({
    items: filtered.map(serializeGarment),
    totalCount: filtered.length,
    activeJobsCount,
    countsByCategory,
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const authError = await requireApiAuth(request);
  if (authError) return authError;
  await ensureSqlitePragmas();

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data upload." }, { status: 400 });
  }

  const rawFiles = formData.getAll("files");
  const singleFile = formData.get("file");
  const candidates = [...rawFiles, ...(singleFile ? [singleFile] : [])].filter(
    (entry): entry is File => entry instanceof File
  );

  if (candidates.length === 0) {
    return NextResponse.json({ error: "No image files provided." }, { status: 400 });
  }
  if (candidates.length > MAX_BATCH_FILES) {
    return NextResponse.json(
      { error: `Maximum ${MAX_BATCH_FILES} files per upload batch.` },
      { status: 400 }
    );
  }

  const rawTier = String(formData.get("processingTier") ?? "auto").toLowerCase();
  const requestedTier: "auto" | "standard" | "batch" =
    rawTier === "standard" || rawTier === "batch" ? rawTier : "auto";
  const batchThreshold = Math.max(2, Number(process.env.AI_BATCH_THRESHOLD ?? 4) || 4);

  const storage = getStorageService();
  const queue = getQueue();
  const created = [];
  const createdIds: string[] = [];
  const errors: Array<{ filename: string; error: string }> = [];

  for (const file of candidates) {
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

    // Magic-byte validation + EXIF auto-orientation via sharp
    let normalizedBuffer: Buffer;
    let ext: string;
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
      const isHeic =
        /heic|heif/i.test(filename) || /heic|heif/i.test(file.type);
      errors.push({
        filename,
        error: isHeic
          ? "This server's image decoder could not read this HEIC/HEIF file. Please export as JPEG/PNG and re-upload."
          : `Invalid or corrupted image file: ${err instanceof Error ? err.message : "decode failed"}`,
      });
      continue;
    }

    const fileId = crypto.randomUUID();
    const originalImageUrl = await storage.save("originals", `${fileId}.${ext}`, normalizedBuffer);

    const garment = await prisma.garment.create({
      data: {
        name: cleanNameFromFile(filename),
        category: "TOP",
        subcategory: null,
        primaryColor: "Black",
        colorHex: getCanonicalHex("Black"),
        secondaryColors: "[]",
        seasons: JSON.stringify(["SPRING", "SUMMER", "AUTUMN", "WINTER"]),
        formality: "CASUAL",
        material: null,
        brand: null,
        tags: "[]",
        notes: null,
        originalImageUrl,
        processedImageUrl: null,
        processingStatus: "QUEUED",
        processingError: null,
        isArchived: false,
      },
    });

    createdIds.push(garment.id);
    created.push(serializeGarment(garment));
  }

  const useBatch =
    createdIds.length >= 2 &&
    (requestedTier === "batch" ||
      (requestedTier === "auto" && createdIds.length >= batchThreshold));

  if (useBatch) {
    queue.enqueueBatch(createdIds);
  } else {
    for (const id of createdIds) {
      queue.enqueue(id, "FULL");
    }
  }

  const statusCode = created.length > 0 ? 201 : 400;
  return NextResponse.json(
    {
      created,
      errors,
      processingTierUsed: useBatch ? "batch" : "standard",
    },
    { status: statusCode }
  );
}
