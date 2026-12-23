import { CANONICAL_COLORS, type CanonicalColorName } from "@/lib/domain/colors";

export interface AlphaBoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface CenteredDrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  canvasSize: number;
}

/**
 * Pure alpha-channel bounding box scan (`alpha > threshold`, default 12).
 * Exported as a pure function so Vitest can verify exact cropping math in Node.
 */
export function computeAlphaBoundingBox(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  alphaThreshold = 12
): AlphaBoundingBox | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const a = rgba[rowOffset + x * 4 + 3];
      if (a > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Computes source crop and destination rect centered on a square `canvasSize x canvasSize`
 * canvas (default 1024x1024) with `marginRatio` (default 0.10 = 10% breathing margin on all sides).
 */
export function computeCenteredDrawRect(
  bbox: AlphaBoundingBox,
  canvasSize = 1024,
  marginRatio = 0.1
): CenteredDrawRect {
  const usable = Math.round(canvasSize * (1 - marginRatio * 2));
  const scale = Math.min(usable / bbox.width, usable / bbox.height);
  const dw = Math.max(1, Math.round(bbox.width * scale));
  const dh = Math.max(1, Math.round(bbox.height * scale));
  const dx = Math.round((canvasSize - dw) / 2);
  const dy = Math.round((canvasSize - dh) / 2);

  return {
    sx: bbox.minX,
    sy: bbox.minY,
    sw: bbox.width,
    sh: bbox.height,
    dx,
    dy,
    dw,
    dh,
    canvasSize,
  };
}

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

export function hasTransparentCorners(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): boolean {
  const points = [
    [2, 2],
    [width - 3, 2],
    [2, height - 3],
    [width - 3, height - 3],
  ];
  let sum = 0;
  for (const [x, y] of points) {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    sum += rgba[(cy * width + cx) * 4 + 3];
  }
  return sum / points.length < 30;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function detectDominantCanonicalColor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): CanonicalColorName {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  const step = Math.max(1, Math.floor(Math.min(width, height) / 48));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      if (rgba[idx + 3] < 128) continue;
      rSum += rgba[idx];
      gSum += rgba[idx + 1];
      bSum += rgba[idx + 2];
      count++;
    }
  }

  if (count === 0) return "BLACK";
  const r = rSum / count;
  const g = gSum / count;
  const b = bSum / count;

  let best: CanonicalColorName = "BLACK";
  let bestDist = Infinity;
  for (const color of CANONICAL_COLORS) {
    if (color.name === "MULTICOLOR") continue;
    const [cr, cg, cb] = hexToRgb(color.hex);
    const dist = Math.sqrt((r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2);
    if (dist < bestDist) {
      bestDist = dist;
      best = color.name;
    }
  }
  return best;
}

/**
 * EXIF auto-orient & downscale a File to <= maxDim (default 1600px) in browser canvas.
 * Returns `{ rawFallback: true }` without throwing for undecodable HEIC/HEIF files.
 */
export async function prepareBrowserImage(
  file: File,
  maxDim = 1600
): Promise<{ blob: Blob; rawFallback: boolean; width: number; height: number }> {
  if (isHeicLike(file) || typeof createImageBitmap !== "function") {
    return { blob: file, rawFallback: true, width: 0, height: 0 };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { blob: file, rawFallback: true, width: 0, height: 0 };

    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9)
    );
    if (!blob) return { blob: file, rawFallback: true, width: 0, height: 0 };
    return { blob, rawFallback: false, width, height };
  } catch {
    return { blob: file, rawFallback: true, width: 0, height: 0 };
  } finally {
    bitmap?.close();
  }
}

/**
 * Takes a transparent RGBA Blob/HTMLImageElement, crops tightly to `alpha > 12`,
 * applies optional gentle brightness/contrast polish, and centers on 1024x1024 with 10% margin.
 */
export async function autoCropAndCenterPng(
  source: Blob | HTMLImageElement,
  options: { canvasSize?: number; marginRatio?: number; normalizeTone?: boolean } = {}
): Promise<{
  blob: Blob;
  dominantColor: CanonicalColorName;
  hasNativeAlpha: boolean;
}> {
  const canvasSize = options.canvasSize ?? 1024;
  const marginRatio = options.marginRatio ?? 0.1;

  let bitmap: ImageBitmap | null = null;
  let width = 0;
  let height = 0;

  try {
    if (source instanceof Blob) {
      bitmap = await createImageBitmap(source);
      width = bitmap.width;
      height = bitmap.height;
    } else {
      width = source.naturalWidth || source.width;
      height = source.naturalHeight || source.height;
    }

    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = width;
    srcCanvas.height = height;
    const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
    if (!srcCtx) throw new Error("2D canvas context unavailable.");

    srcCtx.drawImage(bitmap ?? (source as HTMLImageElement), 0, 0, width, height);
    const imgData = srcCtx.getImageData(0, 0, width, height);
    const hasAlpha = hasTransparentCorners(imgData.data, width, height);
    const dominantColor = detectDominantCanonicalColor(imgData.data, width, height);

    const bbox = computeAlphaBoundingBox(imgData.data, width, height, 12) ?? {
      minX: 0,
      minY: 0,
      maxX: width - 1,
      maxY: height - 1,
      width,
      height,
    };
    const rect = computeCenteredDrawRect(bbox, canvasSize, marginRatio);

    const outCanvas = document.createElement("canvas");
    outCanvas.width = canvasSize;
    outCanvas.height = canvasSize;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx) throw new Error("2D output canvas context unavailable.");

    if (options.normalizeTone) {
      outCtx.filter = "contrast(1.03) brightness(1.02)";
    }
    outCtx.drawImage(
      srcCanvas,
      rect.sx,
      rect.sy,
      rect.sw,
      rect.sh,
      rect.dx,
      rect.dy,
      rect.dw,
      rect.dh
    );

    const outBlob = await new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Canvas PNG encoding failed."))),
        "image/png"
      );
    });

    return { blob: outBlob, dominantColor, hasNativeAlpha: hasAlpha };
  } finally {
    bitmap?.close();
  }
}
