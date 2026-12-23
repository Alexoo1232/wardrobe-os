import sharp from "sharp";
import { prisma } from "@/lib/db";
import { getStorageService } from "@/lib/storage";

const CANVAS_W = 800;
const CANVAS_H = 1000;
const STUDIO_BG = { r: 234, g: 234, b: 227, alpha: 1 }; // #EAEAE3

interface SlotBox {
  centerX: number; // 0..100
  centerY: number; // 0..100
  widthPx: number;
  heightPx: number;
  zIndex: number;
}

export const DEFAULT_SLOT_LAYOUT: Record<string, SlotBox> = {
  HEADWEAR: { centerX: 50, centerY: 11, widthPx: 180, heightPx: 145, zIndex: 4 },
  TOP: { centerX: 43, centerY: 34, widthPx: 330, heightPx: 330, zIndex: 2 },
  OUTERWEAR: { centerX: 60, centerY: 34, widthPx: 340, heightPx: 360, zIndex: 3 },
  ONE_PIECE: { centerX: 46, centerY: 45, widthPx: 360, heightPx: 520, zIndex: 2 },
  BOTTOM: { centerX: 45, centerY: 64, widthPx: 320, heightPx: 360, zIndex: 1 },
  FOOTWEAR: { centerX: 50, centerY: 88, widthPx: 260, heightPx: 175, zIndex: 5 },
  ACCESSORY: { centerX: 80, centerY: 62, widthPx: 200, heightPx: 220, zIndex: 6 },
};

export function getAutoArrangeCoords(slot: string, indexInSlot: number): {
  posX: number;
  posY: number;
  scale: number;
  zIndex: number;
} {
  const base = DEFAULT_SLOT_LAYOUT[slot] ?? DEFAULT_SLOT_LAYOUT.ACCESSORY;
  const offsetX = indexInSlot === 0 ? 0 : (indexInSlot % 2 === 1 ? -14 : 14);
  const offsetY = indexInSlot === 0 ? 0 : Math.min(20, indexInSlot * 8);
  return {
    posX: Math.max(12, Math.min(88, base.centerX + offsetX)),
    posY: Math.max(12, Math.min(88, base.centerY + offsetY)),
    scale: 1,
    zIndex: base.zIndex + indexInSlot,
  };
}

/**
 * Resize and strictly clip a layer buffer to the canvas bounds [0..CANVAS_W, 0..CANVAS_H]
 * so `sharp.composite()` NEVER throws a 500 for out-of-bounds or oversized layers.
 */
async function prepareClampedLayer(
  sourceBuffer: Buffer,
  centerXPct: number,
  centerYPct: number,
  targetW: number,
  targetH: number
): Promise<{ input: Buffer; left: number; top: number } | null> {
  const safeW = Math.max(40, Math.min(CANVAS_W, Math.round(targetW)));
  const safeH = Math.max(40, Math.min(CANVAS_H, Math.round(targetH)));

  const resized = await sharp(sourceBuffer)
    .rotate()
    .ensureAlpha()
    .resize(safeW, safeH, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer({ resolveWithObject: true });

  const w = resized.info.width;
  const h = resized.info.height;
  const cx = (Math.max(-20, Math.min(120, centerXPct)) / 100) * CANVAS_W;
  const cy = (Math.max(-20, Math.min(120, centerYPct)) / 100) * CANVAS_H;

  const rawLeft = Math.round(cx - w / 2);
  const rawTop = Math.round(cy - h / 2);

  // Intersection rectangle with [0..CANVAS_W, 0..CANVAS_H]
  const visLeft = Math.max(0, rawLeft);
  const visTop = Math.max(0, rawTop);
  const visRight = Math.min(CANVAS_W, rawLeft + w);
  const visBottom = Math.min(CANVAS_H, rawTop + h);

  const cropWidth = visRight - visLeft;
  const cropHeight = visBottom - visTop;
  if (cropWidth <= 0 || cropHeight <= 0) return null;

  let finalBuffer = resized.data;
  if (cropWidth !== w || cropHeight !== h) {
    finalBuffer = await sharp(resized.data)
      .extract({
        left: visLeft - rawLeft,
        top: visTop - rawTop,
        width: cropWidth,
        height: cropHeight,
      })
      .png()
      .toBuffer();
  }

  return { input: finalBuffer, left: visLeft, top: visTop };
}

export async function renderOutfitPreview(outfitId: string): Promise<string | null> {
  const outfit = await prisma.outfit.findUnique({
    where: { id: outfitId },
    include: { items: { include: { garment: true } } },
  });
  if (!outfit) return null;

  const storage = getStorageService();
  const previousPreviewUrl = outfit.previewUrl;

  if (outfit.items.length === 0) {
    await prisma.outfit.update({
      where: { id: outfitId },
      data: { previewUrl: null },
    });
    if (previousPreviewUrl) {
      await storage.deleteByUrl(previousPreviewUrl).catch(() => {});
    }
    return null;
  }

  const ordered = outfit.items.slice().sort((a, b) => a.zIndex - b.zIndex);
  const slotCounts = new Map<string, number>();
  const hasOuterwear = ordered.some((i) => i.slot === "OUTERWEAR");

  const composites: Array<{ input: Buffer; left: number; top: number }> = [];

  for (const item of ordered) {
    const imgUrl = item.garment.processedImageUrl ?? item.garment.originalImageUrl;
    const raw = await storage.readByUrl(imgUrl);
    if (!raw) continue;

    const count = slotCounts.get(item.slot) ?? 0;
    slotCounts.set(item.slot, count + 1);

    const base = DEFAULT_SLOT_LAYOUT[item.slot] ?? DEFAULT_SLOT_LAYOUT.ACCESSORY;
    let centerX = base.centerX;
    let centerY = base.centerY;
    let targetW = base.widthPx;
    let targetH = base.heightPx;

    if (outfit.layoutMode === "CANVAS") {
      centerX = item.posX > 0 || item.posY > 0 ? item.posX : base.centerX;
      centerY = item.posX > 0 || item.posY > 0 ? item.posY : base.centerY;
      const clampedScale = Math.max(0.25, Math.min(2.5, item.scale || 1));
      const baseDim = 300;
      targetW = baseDim * clampedScale;
      targetH = baseDim * clampedScale;
    } else {
      // Shift TOP slightly right/center when no outerwear is present
      if (item.slot === "TOP" && !hasOuterwear && count === 0) {
        centerX = 50;
      } else if (count > 0) {
        centerX = Math.max(15, Math.min(85, centerX + (count % 2 === 1 ? -10 : 12)));
        centerY = Math.max(15, Math.min(85, centerY + count * 9));
      }
    }

    try {
      const layer = await prepareClampedLayer(raw, centerX, centerY, targetW, targetH);
      if (layer) composites.push(layer);
    } catch (err) {
      console.warn(
        `[renderOutfitPreview] Skipping invalid layer for garment ${item.garmentId}:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  const canvasBuffer = await sharp({
    create: {
      width: CANVAS_W,
      height: CANVAS_H,
      channels: 4,
      background: STUDIO_BG,
    },
  })
    .composite(composites)
    .png()
    .toBuffer();

  const filename = `${outfitId}-${Date.now()}.png`;
  const previewUrl = await storage.save("previews", filename, canvasBuffer);

  await prisma.outfit.update({
    where: { id: outfitId },
    data: { previewUrl },
  });

  if (previousPreviewUrl && previousPreviewUrl !== previewUrl) {
    await storage.deleteByUrl(previousPreviewUrl).catch(() => {});
  }

  return previewUrl;
}

export async function refreshOutfitsByIds(outfitIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(outfitIds));
  for (const id of uniqueIds) {
    try {
      await renderOutfitPreview(id);
    } catch (err) {
      console.warn(
        `[refreshOutfitsByIds] Failed refreshing preview for outfit ${id}:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }
}

export async function refreshOutfitsForGarment(garmentId: string): Promise<string[]> {
  const links = await prisma.outfitItem.findMany({
    where: { garmentId },
    select: { outfitId: true },
  });
  const outfitIds = Array.from(new Set(links.map((l) => l.outfitId)));
  if (outfitIds.length > 0) {
    await refreshOutfitsByIds(outfitIds);
  }
  return outfitIds;
}
