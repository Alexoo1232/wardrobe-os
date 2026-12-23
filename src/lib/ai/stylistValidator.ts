import { scoreColorHarmony } from "@/lib/domain/colors";
import { AiOutfitProposalsResponseSchema, type GarmentDTO } from "@/lib/domain/schemas";
import { getAutoArrangeCoords } from "@/lib/outfit/preview";

export interface HydratedAiProposal {
  name: string;
  title: string;
  occasion: string;
  seasons: string[];
  rationale: string;
  aiRationale: string;
  harmonyScore: number;
  missingSlots: string[];
  items: Array<{
    garmentId: string;
    slot: string;
    garment: GarmentDTO;
    posX: number;
    posY: number;
    scale: number;
    zIndex: number;
  }>;
}

/**
 * Validates raw AI stylist JSON with Zod and strictly filters every returned
 * `garmentId` against the authenticated user's real database garments so hallucinated
 * or cross-user IDs can never leak into proposals.
 */
export function validateAndHydrateAiProposals(params: {
  rawResponse: unknown;
  userGarments: GarmentDTO[];
  lockedItems: Array<{ slot: string; garmentId: string }>;
  defaultOccasion?: string | null;
  defaultSeasons?: string[];
}): HydratedAiProposal[] {
  const parsed = AiOutfitProposalsResponseSchema.safeParse(params.rawResponse);
  if (!parsed.success) {
    throw new Error(
      `AI stylist response failed validation: ${parsed.error.issues.map((i) => i.message).join("; ")}`
    );
  }

  const byId = new Map(params.userGarments.map((g) => [g.id, g]));
  const validLocked = params.lockedItems.filter((l) => byId.has(l.garmentId));

  return parsed.data.proposals
    .map((proposal, pIdx) => {
      const seenGarments = new Set<string>();
      const slotCounts = new Map<string, number>();

      const items: HydratedAiProposal["items"] = proposal.items
        .map((it) => {
          const garment = byId.get(it.garmentId);
          if (!garment || seenGarments.has(garment.id)) return null;
          seenGarments.add(garment.id);
          const idx = slotCounts.get(it.slot) ?? 0;
          slotCounts.set(it.slot, idx + 1);
          return {
            garmentId: garment.id,
            slot: String(it.slot),
            garment,
            ...getAutoArrangeCoords(it.slot, idx),
          };
        })
        .filter((x): x is HydratedAiProposal["items"][number] => x !== null);

      for (const lock of validLocked) {
        if (!seenGarments.has(lock.garmentId)) {
          const garment = byId.get(lock.garmentId)!;
          seenGarments.add(garment.id);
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

      const title = proposal.title ?? proposal.name ?? `Editorial Look 0${pIdx + 1}`;
      const rationale =
        proposal.aiRationale ?? proposal.rationale ?? "Balanced proportion and color harmony.";

      return {
        name: title,
        title,
        occasion: proposal.occasion ?? params.defaultOccasion ?? "Everyday",
        seasons:
          proposal.seasons.length > 0
            ? proposal.seasons
            : params.defaultSeasons?.length
            ? params.defaultSeasons
            : ["SPRING", "AUTUMN"],
        rationale,
        aiRationale: rationale,
        harmonyScore: scoreColorHarmony(items.map((i) => i.garment.primaryColor)),
        missingSlots,
        items,
      };
    })
    .filter((p) => p.items.length > 0);
}
