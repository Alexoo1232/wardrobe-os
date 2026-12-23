import { scoreColorHarmony } from "@/lib/domain/colors";
import type { GarmentDTO } from "@/lib/domain/schemas";
import { getAutoArrangeCoords } from "@/lib/outfit/preview";

export interface ShuffleOptions {
  seasons: string[];
  formality?: string | null;
  lockedItems: Array<{ slot: string; garmentId: string }>;
  includeOuterwear?: boolean;
  includeHeadwear?: boolean;
  includeAccessory?: boolean;
  preferOnePiece?: boolean;
  /** Optional deterministic RNG for unit testing */
  random?: () => number;
}

export interface ShuffledOutfitItem {
  garmentId: string;
  slot: string;
  garment: GarmentDTO;
  posX: number;
  posY: number;
  scale: number;
  zIndex: number;
}

export interface ShuffleResult {
  items: ShuffledOutfitItem[];
  missingSlots: string[];
  harmonyScore: number;
}

export function generateShuffledOutfit(
  readyGarments: GarmentDTO[],
  options: ShuffleOptions
): ShuffleResult {
  const rng = options.random ?? Math.random;
  const pickRandom = <T>(arr: T[]): T | undefined =>
    arr.length === 0 ? undefined : arr[Math.floor(rng() * arr.length)];

  if (readyGarments.length === 0) {
    return {
      items: [],
      missingSlots: ["TOP", "BOTTOM", "FOOTWEAR"],
      harmonyScore: 0,
    };
  }

  const dtoById = new Map(readyGarments.map((g) => [g.id, g]));
  const preferred = readyGarments.filter((g) => {
    const seasonOk =
      options.seasons.length === 0 || options.seasons.some((s) => g.seasons.includes(s));
    const formalityOk = !options.formality || g.formality === options.formality;
    return seasonOk && formalityOk;
  });

  const poolFor = (category: string): GarmentDTO[] => {
    const pref = preferred.filter((g) => g.category === category);
    return pref.length > 0 ? pref : readyGarments.filter((g) => g.category === category);
  };

  const lockedBySlot = new Map<string, GarmentDTO>();
  for (const lock of options.lockedItems) {
    const g = dtoById.get(lock.garmentId);
    if (g) lockedBySlot.set(lock.slot, g);
  }

  interface Candidate {
    items: Array<{ garmentId: string; slot: string; garment: GarmentDTO }>;
    harmonyScore: number;
  }

  const candidates: Candidate[] = [];
  for (let attempt = 0; attempt < 16; attempt++) {
    const chosen: Array<{ garmentId: string; slot: string; garment: GarmentDTO }> = [];
    const usedIds = new Set<string>();

    const pickSlot = (slot: string, allowOptional: boolean): GarmentDTO | undefined => {
      const locked = lockedBySlot.get(slot);
      if (locked) {
        usedIds.add(locked.id);
        return locked;
      }
      if (!allowOptional) return undefined;
      const pool = poolFor(slot).filter((g) => !usedIds.has(g.id));
      const picked = pickRandom(pool);
      if (picked) usedIds.add(picked.id);
      return picked;
    };

    const hasLockedOnePiece = lockedBySlot.has("ONE_PIECE");
    const hasLockedTopOrBottom = lockedBySlot.has("TOP") || lockedBySlot.has("BOTTOM");
    const useOnePiece =
      hasLockedOnePiece ||
      (!hasLockedTopOrBottom && Boolean(options.preferOnePiece) && poolFor("ONE_PIECE").length > 0);

    if (useOnePiece) {
      const op = pickSlot("ONE_PIECE", true);
      if (op) chosen.push({ garmentId: op.id, slot: "ONE_PIECE", garment: op });
    } else {
      const top = pickSlot("TOP", true);
      const bottom = pickSlot("BOTTOM", true);
      if (top) chosen.push({ garmentId: top.id, slot: "TOP", garment: top });
      if (bottom) chosen.push({ garmentId: bottom.id, slot: "BOTTOM", garment: bottom });
      if (!top && !bottom && poolFor("ONE_PIECE").length > 0) {
        const op = pickSlot("ONE_PIECE", true);
        if (op) chosen.push({ garmentId: op.id, slot: "ONE_PIECE", garment: op });
      }
    }

    const includeOuter = options.includeOuterwear ?? true;
    const outer = pickSlot("OUTERWEAR", includeOuter && rng() > 0.25);
    if (outer) chosen.push({ garmentId: outer.id, slot: "OUTERWEAR", garment: outer });

    const footwear = pickSlot("FOOTWEAR", true);
    if (footwear) chosen.push({ garmentId: footwear.id, slot: "FOOTWEAR", garment: footwear });

    const headwear = pickSlot("HEADWEAR", Boolean(options.includeHeadwear));
    if (headwear) chosen.push({ garmentId: headwear.id, slot: "HEADWEAR", garment: headwear });

    const includeAcc = options.includeAccessory ?? true;
    const accessory = pickSlot("ACCESSORY", includeAcc && rng() > 0.3);
    if (accessory) chosen.push({ garmentId: accessory.id, slot: "ACCESSORY", garment: accessory });

    const harmonyScore = scoreColorHarmony(chosen.map((c) => c.garment.primaryColor));
    candidates.push({ items: chosen, harmonyScore });
  }

  candidates.sort((a, b) => b.harmonyScore - a.harmonyScore);
  const topSlice = candidates.slice(0, Math.min(5, candidates.length));
  const winner = pickRandom(topSlice) ?? candidates[0];

  const slotCounts = new Map<string, number>();
  const hydratedItems: ShuffledOutfitItem[] = winner.items.map((item) => {
    const idx = slotCounts.get(item.slot) ?? 0;
    slotCounts.set(item.slot, idx + 1);
    return {
      ...item,
      ...getAutoArrangeCoords(item.slot, idx),
    };
  });

  const presentSlots = new Set(hydratedItems.map((i) => i.slot));
  const missingSlots: string[] = [];
  if (!presentSlots.has("ONE_PIECE")) {
    if (!presentSlots.has("TOP")) missingSlots.push("TOP");
    if (!presentSlots.has("BOTTOM")) missingSlots.push("BOTTOM");
  }
  if (!presentSlots.has("FOOTWEAR")) missingSlots.push("FOOTWEAR");

  return {
    items: hydratedItems,
    missingSlots,
    harmonyScore: winner.harmonyScore,
  };
}
