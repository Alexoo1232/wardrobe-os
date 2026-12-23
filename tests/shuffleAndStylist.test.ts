import { describe, expect, it } from "vitest";
import { validateAndHydrateAiProposals } from "@/lib/ai/stylistValidator";
import type { GarmentDTO } from "@/lib/domain/schemas";
import { generateShuffledOutfit } from "@/lib/outfit/shuffle";

function makeGarment(overrides: Partial<GarmentDTO> & { id: string; category: string }): GarmentDTO {
  return {
    id: overrides.id,
    userId: "user-1",
    name: overrides.name ?? `Garment ${overrides.id}`,
    category: overrides.category,
    subcategory: null,
    primaryColor: overrides.primaryColor ?? "BLACK",
    colorHex: "#111111",
    secondaryColors: [],
    seasons: overrides.seasons ?? ["SPRING", "AUTUMN"],
    formality: overrides.formality ?? "CASUAL",
    material: null,
    brand: null,
    tags: [],
    notes: null,
    originalImageUrl: `/api/media/user-1/originals/${overrides.id}.jpg`,
    cutoutImageUrl: `/api/media/user-1/cutouts/${overrides.id}.png`,
    studioImageUrl: null,
    activeImageUrl: `/api/media/user-1/cutouts/${overrides.id}.png`,
    processedImageUrl: `/api/media/user-1/cutouts/${overrides.id}.png`,
    assetTier: "FREE_CUTOUT",
    processingStatus: "READY",
    processingError: null,
    isArchived: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

describe("Outfit Shuffle Engine & AI Stylist Validator", () => {
  const sampleCloset: GarmentDTO[] = [
    makeGarment({ id: "top-black", category: "TOP", primaryColor: "BLACK", seasons: ["WINTER", "AUTUMN"] }),
    makeGarment({ id: "top-white", category: "TOP", primaryColor: "WHITE", seasons: ["SUMMER", "SPRING"] }),
    makeGarment({ id: "bot-navy", category: "BOTTOM", primaryColor: "NAVY", seasons: ["SPRING", "SUMMER", "AUTUMN"] }),
    makeGarment({ id: "bot-orange", category: "BOTTOM", primaryColor: "ORANGE", seasons: ["SUMMER"] }),
    makeGarment({ id: "shoe-white", category: "FOOTWEAR", primaryColor: "WHITE", seasons: ["SPRING", "SUMMER", "AUTUMN", "WINTER"] }),
    makeGarment({ id: "outer-olive", category: "OUTERWEAR", primaryColor: "OLIVE", seasons: ["AUTUMN", "WINTER"] }),
  ];

  it("honors locked items, respects season filters, and computes color harmony deterministically", () => {
    let seed = 42;
    const detRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const result = generateShuffledOutfit(sampleCloset, {
      seasons: ["SUMMER"],
      lockedItems: [{ slot: "TOP", garmentId: "top-white" }],
      random: detRng,
    });

    expect(result.items.some((i) => i.slot === "TOP" && i.garmentId === "top-white")).toBe(true);
    expect(result.missingSlots).toEqual([]);
    expect(result.harmonyScore).toBeGreaterThanOrEqual(70);
  });

  it("handles sparse wardrobes gracefully with explicit missingSlots notices", () => {
    const sparse = [makeGarment({ id: "only-top", category: "TOP", primaryColor: "NAVY" })];
    const result = generateShuffledOutfit(sparse, { seasons: [], lockedItems: [] });
    expect(result.items).toHaveLength(1);
    expect(result.missingSlots).toContain("BOTTOM");
    expect(result.missingSlots).toContain("FOOTWEAR");
  });

  it("validates AI stylist JSON with Zod and strips hallucinated or other-user garmentIds", () => {
    const hydrated = validateAndHydrateAiProposals({
      rawResponse: {
        proposals: [
          {
            title: "Clean Editorial",
            occasion: "Everyday",
            seasons: ["SPRING"],
            aiRationale: "Crisp white top anchored with navy trousers.",
            items: [
              { garmentId: "top-white", slot: "TOP" },
              { garmentId: "HALLUCINATED_ID_999", slot: "BOTTOM" },
              { garmentId: "OTHER_USER_GARMENT", slot: "ACCESSORY" },
              { garmentId: "shoe-white", slot: "FOOTWEAR" },
            ],
          },
        ],
      },
      userGarments: sampleCloset,
      lockedItems: [{ slot: "BOTTOM", garmentId: "bot-navy" }],
    });

    expect(hydrated).toHaveLength(1);
    const ids = hydrated[0].items.map((i) => i.garmentId);
    expect(ids).toContain("top-white");
    expect(ids).toContain("shoe-white");
    // Locked item enforced even when model hallucinated BOTTOM
    expect(ids).toContain("bot-navy");
    // Hallucinated & cross-user IDs completely filtered out
    expect(ids).not.toContain("HALLUCINATED_ID_999");
    expect(ids).not.toContain("OTHER_USER_GARMENT");
  });

  it("rejects malformed AI JSON responses via Zod", () => {
    expect(() =>
      validateAndHydrateAiProposals({
        rawResponse: { wrongKey: [] },
        userGarments: sampleCloset,
        lockedItems: [],
      })
    ).toThrow(/validation/i);
  });
});
