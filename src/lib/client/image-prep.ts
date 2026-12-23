const MAX_DIMENSION = 2048;
const MAX_BYTES = 15 * 1024 * 1024;

export function isHeicLike(file: File): boolean {
  const name = (file.name || "").toLowerCase();
  const type = (file.type || "").toLowerCase();
  return (
    type.includes("heic") ||
    type.includes("heif") ||
    name.endsWith(".heic") ||
    name.endsWith(".heif")
  );
}

/**
 * Client-side EXIF auto-rotation and resize (max 2048px longest edge).
 * Gracefully skips <canvas> decoding for HEIC/HEIF or undecodable mobile formats
 * so the raw file is handed to the server for sharp processing / clean error messaging.
 */
export async function prepareImageForUpload(file: File): Promise<{ file: File; skippedReason?: string }> {
  if (file.size > MAX_BYTES) {
    throw new Error(`"${file.name}" exceeds the 15 MB limit.`);
  }

  if (typeof window === "undefined" || typeof createImageBitmap !== "function") {
    return { file };
  }

  if (isHeicLike(file)) {
    return { file, skippedReason: "heic-passthrough" };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = bitmap;

    if (width <= MAX_DIMENSION && height <= MAX_DIMENSION && file.size <= 3 * 1024 * 1024) {
      return { file };
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { file };

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const outType = file.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outType, outType === "image/jpeg" ? 0.88 : undefined)
    );
    if (!blob) return { file };

    const ext = outType === "image/png" ? ".png" : ".jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "garment";
    return {
      file: new File([blob], `${baseName}${ext}`, { type: outType, lastModified: Date.now() }),
    };
  } catch {
    // Undecodable format on this browser: pass through untouched to server
    return { file, skippedReason: "decode-fallback" };
  } finally {
    bitmap?.close();
  }
}
