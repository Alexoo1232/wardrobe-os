import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { getAiProvider, isMockAiMode } from "@/lib/ai";
import { recordAiUsage } from "@/lib/ai/usage";
import { scoreColorHarmony } from "@/lib/domain/colors";
import {
  AiStyleRequestSchema,
  parseJsonArray,
  serializeGarment,
  type GarmentDTO,
} from "@/lib/domain/schemas";
import { getAutoArrangeCoords } from "@/lib/outfit/preview";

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

  const parsed = AiStyleRequestSchema.safeParse(body);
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
    return NextResponse.json(
      { error: "Add and process at least one garment before using AI Style." },
      { status: 400 }
    );
  }

  const allDto = allReady.map(serializeGarment);
  const dtoById = new Map(allDto.map((g) => [g.id, g]));

  // Narrow catalog gently by season/formality while always preserving locked items
  const lockedIds = new Set(req.lockedItems.map((l) => l.garmentId));
  const filteredPool = allReady.filter((g) => {
    if (lockedIds.has(g.id)) return true;
    const gSeasons = parseJsonArray(g.seasons);
    const seasonOk = req.seasons.length === 0 || req.seasons.some((s) => gSeasons.includes(s));
    const formalityOk = !req.formality || g.formality === req.formality;
    return seasonOk && formalityOk;
  });

  const catalogForAi = (filteredPool.length >= 4 ? filteredPool : allReady).map(serializeGarment);
  const validLocked = req.lockedItems.filter((l) => dtoById.has(l.garmentId));

  try {
    const rawProposals = await getAiProvider().generateOutfits({
      garments: catalogForAi,
      seasons: req.seasons,
      formality: req.formality,
      occasion: req.occasion,
      vibePrompt: req.vibePrompt,
      lockedItems: validLocked,
    });

    await recordAiUsage({
      kind: "OUTFIT_STYLE",
      model: process.env.AI_TEXT_MODEL?.trim() || "gemini-helium",
      units: 1,
      isMock: isMockAiMode(),
    });

    const proposals = rawProposals
      .map((proposal) => {
        const seenGarments = new Set<string>();
        const slotCounts = new Map<string, number>();

        const items = proposal.items
          .map((it) => {
            const garment = dtoById.get(it.garmentId);
            if (!garment || seenGarments.has(garment.id)) return null;
            seenGarments.add(garment.id);
            const idx = slotCounts.get(it.slot) ?? 0;
            slotCounts.set(it.slot, idx + 1);
            return {
              garmentId: garment.id,
              slot: it.slot,
              garment,
              ...getAutoArrangeCoords(it.slot, idx),
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        // Enforce locked items even if model omitted one
        for (const lock of validLocked) {
          if (!seenGarments.has(lock.garmentId)) {
            const garment = dtoById.get(lock.garmentId) as GarmentDTO;
            const idx = slotCounts.get(lock.slot) ?? 0;
            slotCounts.set(lock.slot, idx + 1);
            items.push({
              garmentId: garment.id,
              slot: lock.slot,
              garment,
              ...getAutoArrangeCoords(lock.slot, idx),
            });
          }
        }

        const presentSlots = new Set(items.map((i) => i.slot));
        const missingSlots: string[] = [];
        if (!presentSlots.has("ONE_PIECE")) {
          if (!presentSlots.has("TOP")) missingSlots.push("TOP");
          if (!presentSlots.has("BOTTOM")) missingSlots.push("BOTTOM");
        }
        if (!presentSlots.has("FOOTWEAR")) missingSlots.push("FOOTWEAR");

        return {
          name: proposal.name,
          occasion: proposal.occasion ?? req.occasion ?? "Everyday",
          seasons: proposal.seasons.length > 0 ? proposal.seasons : req.seasons,
          rationale: proposal.rationale,
          harmonyScore: scoreColorHarmony(items.map((i) => i.garment.primaryColor)),
          missingSlots,
          items,
        };
      })
      .filter((p) => p.items.length > 0);

    return NextResponse.json({
      proposals,
      provider: getAiProvider().name,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
