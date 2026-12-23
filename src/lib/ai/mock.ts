import sharp from "sharp";
import {
  CANONICAL_COLORS,
  getCanonicalHex,
  normalizeColorName,
  scoreColorHarmony,
} from "@/lib/domain/colors";
import type { GarmentCategory, Season, Formality } from "@/lib/domain/constants";
import type { AiTaggingResult, GarmentDTO } from "@/lib/domain/schemas";
import type {
  AiOutfitProposalRaw,
  AiProvider,
  GenerateOutfitsInput,
  NormalizeImageInput,
  TagGarmentInput,
} from "./types";

function inferCategoryFromHint(hint?: string | null): GarmentCategory {
  const lower = (hint ?? "").toLowerCase();
  if (/shoe|sneaker|boot|loafer|heel|sandal|runner|trainer/.test(lower)) return "FOOTWEAR";
  if (/hat|cap|beanie|bucket|beret/.test(lower)) return "HEADWEAR";
  if (/bag|tote|belt|scarf|glass|watch|jewel|ring|necklace/.test(lower)) return "ACCESSORY";
  if (/coat|jacket|blazer|parka|trench|bomber|cardigan|puffer|vest/.test(lower)) return "OUTERWEAR";
  if (/pant|trouser|jean|short|skirt|cargo|chino|sweatpant/.test(lower)) return "BOTTOM";
  if (/dress|jumpsuit|romper|overall/.test(lower)) return "ONE_PIECE";
  return "TOP";
}

function inferColorFromHint(hint?: string | null): string {
  const lower = (hint ?? "").toLowerCase();
  const candidates = [
    "black", "white", "cream", "gray", "grey", "charcoal", "navy", "blue", "denim",
    "brown", "beige", "tan", "khaki", "olive", "green", "burgundy", "red", "orange",
    "yellow", "pink", "purple",
  ];
  for (const c of candidates) {
    if (lower.includes(c)) return normalizeColorName(c);
  }
  const palette = ["Black", "Cream", "Navy", "Olive", "Gray", "Brown", "Beige", "Blue"];
  const hash = lower.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return palette[hash % palette.length];
}

function titleFromFilename(hint?: string | null): string | null {
  if (!hint) return null;
  const cleaned = hint
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2) return null;
  return cleaned
    .split(" ")
    .slice(0, 5)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

const SUBCATEGORY_BY_CATEGORY: Record<GarmentCategory, string> = {
  TOP: "Heavyweight Tee",
  OUTERWEAR: "Structured Work Jacket",
  BOTTOM: "Wide Pleated Trousers",
  ONE_PIECE: "Midi Utility Dress",
  FOOTWEAR: "Low-Top Leather Sneakers",
  HEADWEAR: "6-Panel Twill Cap",
  ACCESSORY: "Canvas Utility Tote",
};

const SEASONS_BY_CATEGORY: Record<GarmentCategory, Season[]> = {
  TOP: ["SPRING", "SUMMER", "AUTUMN"],
  OUTERWEAR: ["AUTUMN", "WINTER", "SPRING"],
  BOTTOM: ["SPRING", "SUMMER", "AUTUMN", "WINTER"],
  ONE_PIECE: ["SPRING", "SUMMER"],
  FOOTWEAR: ["SPRING", "SUMMER", "AUTUMN", "WINTER"],
  HEADWEAR: ["SPRING", "SUMMER", "AUTUMN"],
  ACCESSORY: ["SPRING", "SUMMER", "AUTUMN", "WINTER"],
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

async function detectDominantCanonicalColor(imageBuffer: Buffer): Promise<string | null> {
  try {
    const { data, info } = await sharp(imageBuffer)
      .resize(64, 64, { fit: "inside" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const w = info.width;
    const h = info.height;
    const x0 = Math.floor(w * 0.25);
    const x1 = Math.ceil(w * 0.75);
    const y0 = Math.floor(h * 0.25);
    const y1 = Math.ceil(h * 0.75);

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;

    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * w + x) * 4;
        if (data[idx + 3] < 128) continue;
        rSum += data[idx];
        gSum += data[idx + 1];
        bSum += data[idx + 2];
        count++;
      }
    }

    if (count === 0) return null;
    const r = rSum / count;
    const g = gSum / count;
    const b = bSum / count;

    let bestName: string = CANONICAL_COLORS[0].name;
    let bestDist = Infinity;
    for (const c of CANONICAL_COLORS) {
      const [cr, cg, cb] = hexToRgb(c.hex);
      const dist = Math.sqrt((r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2);
      if (dist < bestDist) {
        bestDist = dist;
        bestName = c.name;
      }
    }
    return bestName;
  } catch {
    return null;
  }
}

export class MockAiProvider implements AiProvider {
  readonly name = "mock";

  /**
   * Preserves the user's ACTUAL photographed garment instead of replacing it with a
   * synthetic cartoon SVG: auto-orients and prepares the real photo so the subsequent
   * StudioBackgroundRemover extracts a clean RGBA cutout of the real piece onto #EAEAE3.
   */
  async normalizeGarmentImage(
    input: NormalizeImageInput
  ): Promise<{ buffer: Buffer; mimeType: string }> {
    const buffer = await sharp(input.imageBuffer)
      .rotate()
      .resize(1536, 1536, { fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    return { buffer, mimeType: "image/png" };
  }

  async tagGarment(input: TagGarmentInput): Promise<AiTaggingResult> {
    await new Promise((r) => setTimeout(r, 150));
    const category = inferCategoryFromHint(input.filenameHint);
    const sampledColor = await detectDominantCanonicalColor(input.imageBuffer);
    const primaryColor = normalizeColorName(sampledColor ?? inferColorFromHint(input.filenameHint));
    const colorHex = getCanonicalHex(primaryColor);
    const derivedName = titleFromFilename(input.filenameHint);
    const name = derivedName ?? `${primaryColor} ${SUBCATEGORY_BY_CATEGORY[category]}`;
    const formality: Formality = /blazer|trouser|loafer|coat|dress/.test(
      (input.filenameHint ?? "").toLowerCase()
    )
      ? "SMART_CASUAL"
      : "CASUAL";

    return {
      name,
      category,
      subcategory: SUBCATEGORY_BY_CATEGORY[category],
      primaryColor,
      colorHex,
      secondaryColors: [],
      seasons: SEASONS_BY_CATEGORY[category],
      formality,
      material: category === "FOOTWEAR" ? "Leather" : "Cotton",
      brand: null,
      tags: ["studio-local", category.toLowerCase(), primaryColor.toLowerCase()],
    };
  }

  async generateOutfits(input: GenerateOutfitsInput): Promise<AiOutfitProposalRaw[]> {
    await new Promise((r) => setTimeout(r, 400));
    const { garments, lockedItems, seasons, occasion, vibePrompt } = input;
    if (garments.length === 0) return [];

    const byCat = (cat: string) => garments.filter((g) => g.category === cat);
    const lockedBySlot = new Map<string, GarmentDTO>();
    for (const lock of lockedItems) {
      const found = garments.find((g) => g.id === lock.garmentId);
      if (found) lockedBySlot.set(lock.slot, found);
    }

    const strategies: Array<{ title: string; label: string; rationale: string }> = [
      {
        title: "Clean Uniform",
        label: "Minimal",
        rationale:
          "Balanced neutral foundation with clean proportions designed for effortless daily rotation.",
      },
      {
        title: "Editorial Contrast",
        label: "Contrast",
        rationale:
          "Pairs structured lines with a deliberate tonal shift to create strong visual hierarchy.",
      },
      {
        title: "Studio Layered",
        label: "Layered",
        rationale:
          "Built around textural depth and adaptable layering suited for shifting temperatures.",
      },
    ];

    const proposals: AiOutfitProposalRaw[] = strategies.map((strategy, idx) => {
      const used = new Set<string>();
      const items: Array<{ garmentId: string; slot: string }> = [];

      const pick = (slot: string, pool: GarmentDTO[]): GarmentDTO | undefined => {
        const locked = lockedBySlot.get(slot);
        if (locked) {
          used.add(locked.id);
          return locked;
        }
        const avail = pool.filter((g) => !used.has(g.id));
        if (avail.length === 0) return undefined;
        const chosen = avail[(idx * 3 + items.length) % avail.length];
        used.add(chosen.id);
        return chosen;
      };

      const hasLockedOnePiece = lockedBySlot.has("ONE_PIECE");
      if (hasLockedOnePiece) {
        const op = pick("ONE_PIECE", byCat("ONE_PIECE"));
        if (op) items.push({ garmentId: op.id, slot: "ONE_PIECE" });
      } else {
        const top = pick("TOP", byCat("TOP"));
        const bottom = pick("BOTTOM", byCat("BOTTOM"));
        if (top) items.push({ garmentId: top.id, slot: "TOP" });
        if (bottom) items.push({ garmentId: bottom.id, slot: "BOTTOM" });
        if (!top && !bottom) {
          const op = pick("ONE_PIECE", byCat("ONE_PIECE"));
          if (op) items.push({ garmentId: op.id, slot: "ONE_PIECE" });
        }
      }

      const outer = lockedBySlot.has("OUTERWEAR") || idx === 2
        ? pick("OUTERWEAR", byCat("OUTERWEAR"))
        : byCat("OUTERWEAR").length > 0 && idx !== 0
        ? pick("OUTERWEAR", byCat("OUTERWEAR"))
        : undefined;
      if (outer) items.push({ garmentId: outer.id, slot: "OUTERWEAR" });

      const footwear = pick("FOOTWEAR", byCat("FOOTWEAR"));
      if (footwear) items.push({ garmentId: footwear.id, slot: "FOOTWEAR" });

      const headwear = lockedBySlot.has("HEADWEAR") ? pick("HEADWEAR", byCat("HEADWEAR")) : undefined;
      if (headwear) items.push({ garmentId: headwear.id, slot: "HEADWEAR" });

      const acc = lockedBySlot.has("ACCESSORY") || (idx >= 1 && byCat("ACCESSORY").length > 0)
        ? pick("ACCESSORY", byCat("ACCESSORY"))
        : undefined;
      if (acc) items.push({ garmentId: acc.id, slot: "ACCESSORY" });

      const colors = items
        .map((it) => garments.find((g) => g.id === it.garmentId)?.primaryColor ?? "Black");
      const score = scoreColorHarmony(colors);
      const vibeNote = vibePrompt?.trim() ? ` Styled for "${vibePrompt.trim()}".` : "";

      return {
        name: `${strategy.title} (${occasion || strategy.label})`,
        occasion: occasion || "Everyday",
        seasons: seasons.length > 0 ? seasons : ["SPRING", "AUTUMN"],
        rationale: `${strategy.rationale} Color harmony score: ${score}/100.${vibeNote}`,
        items,
      };
    });

    return proposals.filter((p) => p.items.length > 0);
  }
}
