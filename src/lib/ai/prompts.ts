import { CANONICAL_COLOR_NAMES } from "@/lib/domain/colors";
import { FORMALITIES, GARMENT_CATEGORIES, MAX_HINT_LENGTH, SEASONS } from "@/lib/domain/constants";
import type { GarmentDTO } from "@/lib/domain/schemas";

export function buildNormalizationPrompt(
  categoryHint?: string | null,
  userHint?: string | null,
  nativeTransparency: boolean = process.env.AI_NATIVE_TRANSPARENCY !== "false"
): string {
  const category = (categoryHint ?? "").toUpperCase();

  let framingDirective: string;
  if (category === "FOOTWEAR") {
    framingDirective =
      "Restage this exact footwear item in a crisp 3/4 side profile studio shot showing its exact sole, laces, stitching, and silhouette.";
  } else if (category === "HEADWEAR" || category === "ACCESSORY") {
    framingDirective =
      "Restage this exact item upright in a crisp 3/4 front studio angle showing its exact structure, hardware, and surface details.";
  } else if (
    category === "TOP" ||
    category === "OUTERWEAR" ||
    category === "BOTTOM" ||
    category === "ONE_PIECE"
  ) {
    framingDirective =
      "Restage this exact garment as a freshly steamed, neatly arranged, symmetric top-down flat-lay studio photograph with sleeves/legs/hems laid cleanly flat and heavy creases smoothed out.";
  } else {
    framingDirective =
      "Restage this exact item in a uniform studio catalog pose: freshly steamed symmetric top-down flat-lay for tops, outerwear, bottoms, and one-pieces; crisp 3/4 side profile for footwear; crisp 3/4 front view for headwear, bags, and accessories.";
  }

  const backdropLine = nativeTransparency
    ? "BACKGROUND: Output a true native transparent alpha-channel PNG with ZERO background fill, zero checkerboard, zero backdrop color, and zero cast/drop shadows so only the cleanly isolated garment pixels remain opaque."
    : "BACKDROP: Solid completely flat matte warm studio off-white/stone (#EAEAE3) with zero gradient, texture, or floor seam so white and dark garments alike retain clean edges and match the WARDROBE//OS studio tile backdrop.";

  const lines = [
    "STRICT PHOTO-EDITING TASK (DO NOT GENERATE A NEW OR DIFFERENT GARMENT): Edit the attached reference photograph so the output depicts the EXACT SAME physical garment from the photo, merely freshly steamed, neatly laid flat, and cleanly isolated.",
    framingDirective,
    "ABSOLUTE FIDELITY REQUIREMENTS: Preserve 100% of the real garment's identity from the reference photo — exact silhouette, cut, collar/neckline, sleeve and hem proportions, exact color shade, dye wash, fading, fabric weave/texture, every print, graphic, text, logo, embroidery, stripe, plaid, pattern scale, button, zipper, snap, pocket, drawstring, cuff, and seam stitch in its exact original placement. Do NOT invent, redesign, simplify, or swap in a generic stock-photo garment.",
    "REMOVE ONLY: wrinkles, heavy folds, crumpling, hangers, hands, body parts, price tags, lint, and all background room/floor/bed/mirror clutter.",
    "LIGHTING & COMPOSITION: Uniform soft diffused zero-shadow softbox studio lighting across the entire piece with no drop shadows or harsh glare. Center the garment cleanly with ~10% empty margin on all four sides.",
    backdropLine,
  ];

  const sanitizedHint = userHint?.trim().slice(0, MAX_HINT_LENGTH);
  if (sanitizedHint) {
    lines.push(`Additional user correction instruction: ${sanitizedHint}`);
  }

  return lines.join(" ");
}

export function buildTaggingPrompt(): string {
  return [
    "Analyze this studio garment image and return ONLY a strict JSON object with no markdown fences and no extra commentary.",
    "Use these exact allowed enums:",
    `- category: one of ${GARMENT_CATEGORIES.join(" | ")}`,
    `- primaryColor: MUST be one of ${CANONICAL_COLOR_NAMES.join(" | ")}`,
    `- secondaryColors: array of 0-4 values strictly from ${CANONICAL_COLOR_NAMES.join(" | ")}`,
    `- seasons: array of 1-4 values from ${SEASONS.join(" | ")}`,
    `- formality: one of ${FORMALITIES.join(" | ")}`,
    "JSON schema:",
    JSON.stringify({
      name: "Short descriptive title (3-5 words, e.g., Charcoal Heavyweight Hoodie)",
      category: "TOP",
      subcategory: "Specific type (e.g., Heavyweight Hoodie, Pleated Trousers, Low-Top Sneakers)",
      primaryColor: "CHARCOAL",
      colorHex: "#3B3E42",
      secondaryColors: [],
      seasons: ["AUTUMN", "WINTER"],
      formality: "CASUAL",
      material: "Cotton or null",
      brand: "Visible brand or null",
      tags: ["streetwear", "boxy", "layering"],
    }),
  ].join("\n");
}

export interface StylistPromptInput {
  garments: GarmentDTO[];
  seasons: string[];
  formality?: string | null;
  occasion?: string | null;
  vibePrompt?: string | null;
  lockedItems: Array<{ slot: string; garmentId: string }>;
}

export function buildStylistPrompt(input: StylistPromptInput): string {
  const catalog = input.garments.map((g) => ({
    id: g.id,
    name: g.name,
    category: g.category,
    subcategory: g.subcategory,
    color: g.primaryColor,
    seasons: g.seasons,
    formality: g.formality,
    material: g.material,
    tags: g.tags,
  }));

  const constraints = [
    input.seasons.length > 0 ? `Preferred seasons: ${input.seasons.join(", ")}` : "Seasons: any",
    input.formality ? `Target formality: ${input.formality}` : "Formality: flexible",
    input.occasion ? `Occasion: ${input.occasion}` : "Occasion: everyday",
    input.vibePrompt ? `User vibe/prompt: ${input.vibePrompt}` : null,
    input.lockedItems.length > 0
      ? `LOCKED items (MUST appear in every proposal in their assigned slot): ${JSON.stringify(input.lockedItems)}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  return [
    "You are an editorial fashion stylist for WARDROBE//OS.",
    "Propose EXACTLY 3 distinct, cohesive outfits using ONLY garment IDs from the catalog below.",
    "Direction for the 3 proposals: (1) Minimal / Clean, (2) Editorial / Contrast, (3) Layered / Expressive.",
    "Rules:",
    "- Never invent garment IDs that are not in the catalog.",
    "- Every locked item MUST be included in every proposal.",
    "- Do NOT combine ONE_PIECE with TOP or BOTTOM.",
    "- If a category is missing from the catalog, create the best partial outfit without erroring.",
    "- Assign each garment a valid slot: HEADWEAR | OUTERWEAR | TOP | BOTTOM | ONE_PIECE | FOOTWEAR | ACCESSORY.",
    "- Keep each rationale concise (1-2 sentences explaining color, proportion, and vibe).",
    "- Return ONLY strict JSON matching: { \"proposals\": [{ \"name\": string, \"occasion\": string, \"seasons\": string[], \"rationale\": string, \"items\": [{ \"garmentId\": string, \"slot\": string }] }] }",
    "",
    "Constraints:",
    constraints,
    "",
    "Catalog:",
    JSON.stringify(catalog),
  ].join("\n");
}
