import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guard";
import { MAX_UPLOAD_BYTES } from "@/lib/domain/constants";
import { getStorageService } from "@/lib/storage";

const PresignSchema = z.object({
  bucket: z.enum(["originals", "cutouts", "studio"]).default("originals"),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
});

function extFromMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/heic") return "heic";
  if (mime === "image/heif") return "heif";
  return "jpg";
}

/**
 * Direct-to-R2/S3 presigned upload URL endpoint so bulk mobile uploads bypass
 * serverless body-size limits (e.g., Vercel 4.5 MB). Falls back gracefully to
 * `{ mode: "server" }` when running with local disk storage.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = PresignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const storage = getStorageService();
  if (!storage.supportsPresignedUploads || !storage.createPresignedUploadUrl) {
    return NextResponse.json({
      mode: "server",
      driver: storage.driver,
      uploadEndpoint: "/api/garments/upload",
    });
  }

  const filename = `${crypto.randomUUID()}.${extFromMime(parsed.data.contentType)}`;
  const presigned = await storage.createPresignedUploadUrl({
    userId: auth.user.id,
    bucket: parsed.data.bucket,
    filename,
    contentType: parsed.data.contentType,
  });

  return NextResponse.json({
    mode: "presigned",
    driver: storage.driver,
    ...presigned,
  });
}

