import { z } from "zod";
import {
  ASSET_TIERS,
  FORMALITIES,
  GARMENT_CATEGORIES,
  LAYOUT_MODES,
  MAX_HINT_LENGTH,
  OUTFIT_SLOTS,
  OUTFIT_SOURCES,
  SEASONS,
} from "./constants";
import { CANONICAL_COLOR_NAMES, getCanonicalHex, normalizeColorName } from "./colors";
import type { Garment, Outfit, OutfitItem } from "@prisma/client";

export const GarmentCategorySchema = z.enum(GARMENT_CATEGORIES);
export const OutfitSlotSchema = z.enum(OUTFIT_SLOTS);
export const SeasonSchema = z.enum(SEASONS);
export const FormalitySchema = z.enum(FORMALITIES);
export const AssetTierSchema = z.enum(ASSET_TIERS);
export const OutfitSourceSchema = z.enum(OUTFIT_SOURCES);
export const LayoutModeSchema = z.enum(LAYOUT_MODES);

export const GarmentUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  category: GarmentCategorySchema.optional(),
  subcategory: z.string().trim().max(80).nullable().optional(),
  primaryColor: z.string().trim().min(1).max(40).optional(),
  colorHex: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  secondaryColors: z.array(z.string().trim().min(1).max(40)).max(6).optional(),
  seasons: z.array(SeasonSchema).min(1).max(4).optional(),
  formality: FormalitySchema.optional(),
  material: z.string().trim().max(80).nullable().optional(),
  brand: z.string().trim().max(80).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  isArchived: z.boolean().optional(),
  activeAsset: z.enum(["ORIGINAL", "CUTOUT", "STUDIO"]).optional(),
});

export const StudioRemakeRequestSchema = z.object({
  hint: z
    .string()
    .trim()
    .max(MAX_HINT_LENGTH, `Hint must be at most ${MAX_HINT_LENGTH} characters`)
    .optional(),
});

export const OutfitItemInputSchema = z.object({
  garmentId: z.string().trim().min(1),
  slot: OutfitSlotSchema,
  posX: z.number().finite().min(0).max(100).default(50),
  posY: z.number().finite().min(0).max(100).default(50),
  scale: z.number().finite().min(0.25).max(3).default(1),
  zIndex: z.number().int().min(0).max(100).default(1),
});

export const OutfitCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  occasion: z.string().trim().max(60).nullable().optional(),
  seasons: z.array(SeasonSchema).max(4).default(["SPRING", "AUTUMN"]),
  notes: z.string().trim().max(1000).nullable().optional(),
  source: OutfitSourceSchema.default("MANUAL"),
  aiRationale: z.string().trim().max(1200).nullable().optional(),
  layoutMode: LayoutModeSchema.default("SLOTS"),
  items: z.array(OutfitItemInputSchema).min(1).max(16),
});

export const OutfitUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  occasion: z.string().trim().max(60).nullable().optional(),
  seasons: z.array(SeasonSchema).max(4).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  source: OutfitSourceSchema.optional(),
  aiRationale: z.string().trim().max(1200).nullable().optional(),
  layoutMode: LayoutModeSchema.optional(),
  items: z.array(OutfitItemInputSchema).min(1).max(16).optional(),
});

export const LockedItemSchema = z.object({
  slot: OutfitSlotSchema,
  garmentId: z.string().trim().min(1),
});

export const ShuffleRequestSchema = z.object({
  seasons: z.array(SeasonSchema).max(4).default([]),
  formality: FormalitySchema.nullable().optional(),
  occasion: z.string().trim().max(60).nullable().optional(),
  lockedItems: z.array(LockedItemSchema).default([]),
  includeOuterwear: z.boolean().default(true),
  includeHeadwear: z.boolean().default(false),
  includeAccessory: z.boolean().default(true),
  preferOnePiece: z.boolean().default(false),
});

export const AiStyleRequestSchema = z.object({
  seasons: z.array(SeasonSchema).max(4).default([]),
  formality: FormalitySchema.nullable().optional(),
  occasion: z.string().trim().max(60).nullable().optional(),
  vibePrompt: z.string().trim().max(240).optional(),
  lockedItems: z.array(LockedItemSchema).default([]),
});

export const AiTaggingResultSchema = z.object({
  name: z.string().trim().min(1).max(100),
  category: GarmentCategorySchema,
  subcategory: z.string().trim().max(80).nullable().optional(),
  primaryColor: z.string().trim().min(1).max(40).transform((val) => normalizeColorName(val)),
  colorHex: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .optional(),
  secondaryColors: z
    .array(z.string().trim().min(1).max(40))
    .max(5)
    .default([])
    .transform((arr) => Array.from(new Set(arr.map((c) => normalizeColorName(c))))),
  seasons: z.array(SeasonSchema).min(1).max(4).default(["SPRING", "AUTUMN"]),
  formality: FormalitySchema.default("CASUAL"),
  material: z.string().trim().max(80).nullable().optional(),
  brand: z.string().trim().max(80).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).default([]),
});

export type AiTaggingResult = z.infer<typeof AiTaggingResultSchema> & {
  primaryColor: (typeof CANONICAL_COLOR_NAMES)[number];
  colorHex: string;
};

export const AiOutfitProposalSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  name: z.string().trim().min(1).max(100).optional(),
  occasion: z.string().trim().max(60).optional(),
  seasons: z.array(SeasonSchema).max(4).default(["SPRING", "AUTUMN"]),
  aiRationale: z.string().trim().min(1).max(600).optional(),
  rationale: z.string().trim().min(1).max(600).optional(),
  items: z
    .array(
      z.object({
        garmentId: z.string().trim().min(1),
        slot: OutfitSlotSchema,
      })
    )
    .min(1)
    .max(12),
});

export const AiOutfitProposalsResponseSchema = z.object({
  proposals: z.array(AiOutfitProposalSchema).min(1).max(3),
});

export function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === "string");
    }
    return [];
  } catch {
    return [];
  }
}

export function serializeJsonArray(values: string[] | undefined): string {
  if (!values) return "[]";
  const cleaned = Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
  return JSON.stringify(cleaned);
}

export interface GarmentDTO {
  id: string;
  userId: string;
  name: string;
  category: string;
  subcategory: string | null;
  primaryColor: string;
  colorHex: string;
  secondaryColors: string[];
  seasons: string[];
  formality: string;
  material: string | null;
  brand: string | null;
  tags: string[];
  notes: string | null;
  originalImageUrl: string;
  cutoutImageUrl: string | null;
  studioImageUrl: string | null;
  activeImageUrl: string;
  /** Backwards-compatible alias pointing to active studio/cutout image */
  processedImageUrl: string | null;
  assetTier: string;
  processingStatus: string;
  processingError: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OutfitItemDTO {
  id: string;
  outfitId: string;
  garmentId: string;
  slot: string;
  posX: number;
  posY: number;
  scale: number;
  zIndex: number;
  garment: GarmentDTO;
}

export interface OutfitDTO {
  id: string;
  userId: string;
  name: string;
  occasion: string | null;
  seasons: string[];
  notes: string | null;
  source: string;
  aiRationale: string | null;
  layoutMode: string;
  previewUrl: string | null;
  createdAt: string;
  updatedAt: string;
  items: OutfitItemDTO[];
}

export function serializeGarment(g: Garment): GarmentDTO {
  const canonical = normalizeColorName(g.primaryColor);
  const processed = g.studioImageUrl ?? g.cutoutImageUrl ?? null;
  return {
    id: g.id,
    userId: g.userId,
    name: g.name,
    category: g.category,
    subcategory: g.subcategory,
    primaryColor: canonical,
    colorHex: g.colorHex ?? getCanonicalHex(canonical),
    secondaryColors: parseJsonArray(g.secondaryColors),
    seasons: parseJsonArray(g.seasons),
    formality: g.formality,
    material: g.material,
    brand: g.brand,
    tags: parseJsonArray(g.tags),
    notes: g.notes,
    originalImageUrl: g.originalImageUrl,
    cutoutImageUrl: g.cutoutImageUrl,
    studioImageUrl: g.studioImageUrl,
    activeImageUrl: g.activeImageUrl || processed || g.originalImageUrl,
    processedImageUrl: processed,
    assetTier: g.assetTier,
    processingStatus: g.processingStatus,
    processingError: g.processingError,
    isArchived: g.isArchived,
    createdAt: g.createdAt.toISOString(),
    updatedAt: g.updatedAt.toISOString(),
  };
}

export function serializeOutfit(
  o: Outfit & { items: Array<OutfitItem & { garment: Garment }> }
): OutfitDTO {
  return {
    id: o.id,
    userId: o.userId,
    name: o.name,
    occasion: o.occasion,
    seasons: parseJsonArray(o.seasons),
    notes: o.notes,
    source: o.source,
    aiRationale: o.aiRationale,
    layoutMode: o.layoutMode,
    previewUrl: o.previewUrl,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    items: o.items
      .slice()
      .sort((a, b) => a.zIndex - b.zIndex)
      .map((item) => ({
        id: item.id,
        outfitId: item.outfitId,
        garmentId: item.garmentId,
        slot: item.slot,
        posX: item.posX,
        posY: item.posY,
        scale: item.scale,
        zIndex: item.zIndex,
        garment: serializeGarment(item.garment),
      })),
  };
}
