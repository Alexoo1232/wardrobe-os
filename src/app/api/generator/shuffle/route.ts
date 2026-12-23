import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { scoreColorHarmony } from "@/lib/domain/colors";
import {
  parseJsonArray,
  serializeGarment,
  ShuffleRequestSchema,
  type GarmentDTO,
} from "@/lib/domain/schemas";
import { getAutoArrangeCoords } from "@/lib/outfit/preview";

function pickRandom<T>(arr: T[]): T | undefined {
  if (arr.length === 0) return undefined;
  return arr[Math.floor(Math.random() * arr.length)];
}

export async function POST(request: Request): Promise<NextResponse> {
  const authError = await requireApiAuth(request);
  if (authError) return authError;
  await ensureSqlitePragmas();

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = ShuffleRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const req = parsed.data;
  const allReady = await prisma.garment.findMany({
    where: { isArchived: false, processingStatus: "READY" },
  });

  if (allReady.length === 0) {
    return NextResponse.json({
      items: [],
      missingSlots: ["TOP", "BOTTOM", "FOOTWEAR"],
      harmonyScore: 0,
      note: "No READY garments in closet yet.",
    });
  }

  // Prefer garments matching filters, falling back to full READY closet when a slot runs dry
  const matchesFilter = (g: (typeof allReady)[number]): boolean => {
    const gSeasons = parseJsonArray(g.seasons);
    const seasonOk = req.seasons.length === 0 || req.seasons.some((s) => gSeasons.includes(s));
    const formalityOk = !req.formality || g.formality === req.formality;
    return seasonOk && formalityOk;
  };

  const preferred = allReady.filter(matchesFilter);
  const allDto = allReady.map(serializeGarment);
  const preferredDto = preferred.map(serializeGarment);
  const dtoById = new Map(allDto.map((g) => [g.id, g]));

  const poolFor = (category: string): GarmentDTO[] => {
    const pref = preferredDto.filter((g) => g.category === category);
    return pref.length > 0 ? pref : allDto.filter((g) => g.category === category);
  };

  const lockedBySlot = new Map<string, GarmentDTO>();
  for (const lock of req.lockedItems) {
    const g = dtoById.get(lock.garmentId);
    if (g) lockedBySlot.set(lock.slot, g);
  }

  // Generate 16 random candidate outfits and score by color harmony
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
      (!hasLockedTopOrBottom && req.preferOnePiece && poolFor("ONE_PIECE").length > 0);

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

    const outer = pickSlot("OUTERWEAR", req.includeOuterwear && Math.random() > 0.25);
    if (outer) chosen.push({ garmentId: outer.id, slot: "OUTERWEAR", garment: outer });

    const footwear = pickSlot("FOOTWEAR", true);
    if (footwear) chosen.push({ garmentId: footwear.id, slot: "FOOTWEAR", garment: footwear });

    const headwear = pickSlot("HEADWEAR", req.includeHeadwear);
    if (headwear) chosen.push({ garmentId: headwear.id, slot: "HEADWEAR", garment: headwear });

    const accessory = pickSlot("ACCESSORY", req.includeAccessory && Math.random() > 0.3);
    if (accessory) chosen.push({ garmentId: accessory.id, slot: "ACCESSORY", garment: accessory });

    const colors = chosen.map((c) => c.garment.primaryColor);
    const harmonyScore = scoreColorHarmony(colors);
    candidates.push({ items: chosen, harmonyScore });
  }

  candidates.sort((a, b) => b.harmonyScore - a.harmonyScore);
  // Pick randomly among the top 5 harmonious candidates so repeated shuffles stay varied
  const topSlice = candidates.slice(0, Math.min(5, candidates.length));
  const winner = pickRandom(topSlice) ?? candidates[0];

  const slotCounts = new Map<string, number>();
  const hydratedItems = winner.items.map((item) => {
    const idx = slotCounts.get(item.slot) ?? 0;
    slotCounts.set(item.slot, idx + 1);
    const coords = getAutoArrangeCoords(item.slot, idx);
    return {
      ...item,
      ...coords,
    };
  });

  const presentSlots = new Set(hydratedItems.map((i) => i.slot));
  const missingSlots: string[] = [];
  if (!presentSlots.has("ONE_PIECE")) {
    if (!presentSlots.has("TOP")) missingSlots.push("TOP");
    if (!presentSlots.has("BOTTOM")) missingSlots.push("BOTTOM");
  }
  if (!presentSlots.has("FOOTWEAR")) missingSlots.push("FOOTWEAR");

  return NextResponse.json({
    items: hydratedItems,
    missingSlots,
    harmonyScore: winner.harmonyScore,
  });
}
