import sharp from "sharp";

export interface BackgroundRemover {
  remove(inputPng: Buffer): Promise<{ buffer: Buffer; method: "native-alpha" | "flood-fill" | "raw" }>;
}

const CANVAS_SIZE = 1024;
const INNER_FIT_SIZE = 820; // Leaves ~10% uniform margin on all sides

async function hasExistingTransparency(buffer: Buffer): Promise<boolean> {
  const { data, info } = await sharp(buffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.channels < 4) return false;
  const w = info.width;
  const h = info.height;
  const samplePoints = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
    [Math.floor(w / 2), 2],
    [Math.floor(w / 2), h - 3],
  ];

  let cornerAlphaSum = 0;
  for (const [x, y] of samplePoints) {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    cornerAlphaSum += data[(cy * w + cx) * 4 + 3];
  }
  const meanCornerAlpha = cornerAlphaSum / samplePoints.length;

  // Check center isn't empty either
  let centerOpaque = 0;
  const cx0 = Math.floor(w * 0.35);
  const cx1 = Math.floor(w * 0.65);
  const cy0 = Math.floor(h * 0.35);
  const cy1 = Math.floor(h * 0.65);
  const step = Math.max(1, Math.floor((cx1 - cx0) / 10));
  for (let y = cy0; y < cy1; y += step) {
    for (let x = cx0; x < cx1; x += step) {
      if (data[(y * w + x) * 4 + 3] > 200) centerOpaque++;
    }
  }

  return meanCornerAlpha < 30 && centerOpaque > 8;
}

/**
 * Edge-connected BFS flood-fill fallback that samples the 4 corners and removes
 * only background pixels connected to the image border, protecting white/light garment details.
 */
async function floodFillBackgroundRemoval(inputBuffer: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(inputBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const pixels = new Uint8Array(data);

  const sampleCoords = [
    [1, 1],
    [w - 2, 1],
    [1, h - 2],
    [w - 2, h - 2],
  ];
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const [x, y] of sampleCoords) {
    const idx = (Math.max(0, y) * w + Math.max(0, x)) * 4;
    rSum += pixels[idx];
    gSum += pixels[idx + 1];
    bSum += pixels[idx + 2];
  }
  const bgR = rSum / sampleCoords.length;
  const bgG = gSum / sampleCoords.length;
  const bgB = bSum / sampleCoords.length;

  const threshold = 34; // RGB Euclidean distance
  const featherOuter = 48;
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const dist = (idx4: number): number => {
    const dr = pixels[idx4] - bgR;
    const dg = pixels[idx4 + 1] - bgG;
    const db = pixels[idx4 + 2] - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  const pushIfBg = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    visited[p] = 1;
    const d = dist(p * 4);
    if (d <= threshold) {
      queue[tail++] = p;
    } else if (d <= featherOuter) {
      const alphaScale = (d - threshold) / (featherOuter - threshold);
      pixels[p * 4 + 3] = Math.round(pixels[p * 4 + 3] * alphaScale);
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushIfBg(0, y);
    pushIfBg(w - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    pixels[p * 4 + 3] = 0;
    const x = p % w;
    const y = (p - x) / w;
    pushIfBg(x + 1, y);
    pushIfBg(x - 1, y);
    pushIfBg(x, y + 1);
    pushIfBg(x, y - 1);
  }

  return sharp(Buffer.from(pixels), {
    raw: { width: w, height: h, channels: 4 },
  })
    .png()
    .toBuffer();
}

async function trimAndCenter(rgbaPng: Buffer): Promise<Buffer> {
  let trimmed: Buffer;
  try {
    trimmed = await sharp(rgbaPng)
      .ensureAlpha()
      .trim({ threshold: 10 })
      .png()
      .toBuffer();
  } catch {
    trimmed = rgbaPng;
  }

  const resized = await sharp(trimmed)
    .resize(INNER_FIT_SIZE, INNER_FIT_SIZE, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: CANVAS_SIZE,
      height: CANVAS_SIZE,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: resized, gravity: "center" }])
    .png()
    .toBuffer();
}

export class StudioBackgroundRemover implements BackgroundRemover {
  async remove(
    inputBuffer: Buffer
  ): Promise<{ buffer: Buffer; method: "native-alpha" | "flood-fill" | "raw" }> {
    const pngInput = await sharp(inputBuffer).rotate().ensureAlpha().png().toBuffer();

    // 1. Primary: native RGBA transparency from gemini-nano-banana-3 (Background.TRANSPARENT)
    try {
      if (await hasExistingTransparency(pngInput)) {
        return { buffer: await trimAndCenter(pngInput), method: "native-alpha" };
      }
    } catch {
      // Continue to border flood-fill fallback
    }

    // 2. Fallback 1: pure-sharp edge-connected border flood-fill (zero duplicate libvips/ONNX deps)
    try {
      const flooded = await floodFillBackgroundRemoval(pngInput);
      return { buffer: await trimAndCenter(flooded), method: "flood-fill" };
    } catch (ffErr) {
      console.warn(
        "[StudioBackgroundRemover] Flood-fill fallback failed, preserving normalized PNG:",
        ffErr instanceof Error ? ffErr.message : String(ffErr)
      );
    }

    // 3. Fallback 2: preserve normalized image cleanly rather than discarding it
    return { buffer: await trimAndCenter(pngInput), method: "raw" };
  }
}
