export const GARMENT_CATEGORIES = [
  "TOP",
  "BOTTOM",
  "OUTERWEAR",
  "FOOTWEAR",
  "ONE_PIECE",
  "ACCESSORY",
  "HEADWEAR",
] as const;
export type GarmentCategory = (typeof GARMENT_CATEGORIES)[number];

export const OUTFIT_SLOTS = [
  "HEADWEAR",
  "OUTERWEAR",
  "TOP",
  "BOTTOM",
  "ONE_PIECE",
  "FOOTWEAR",
  "ACCESSORY",
] as const;
export type OutfitSlot = (typeof OUTFIT_SLOTS)[number];

export const SEASONS = ["SPRING", "SUMMER", "AUTUMN", "WINTER"] as const;
export type Season = (typeof SEASONS)[number];

export const FORMALITIES = [
  "CASUAL",
  "SMART_CASUAL",
  "FORMAL",
  "ATHLETIC",
  "LOUNGEWEAR",
] as const;
export type Formality = (typeof FORMALITIES)[number];

export const PROCESSING_STATUSES = [
  "QUEUED",
  "NORMALIZING",
  "TAGGING",
  "READY",
  "FAILED",
] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export const ACTIVE_PROCESSING_STATUSES: readonly ProcessingStatus[] = [
  "QUEUED",
  "NORMALIZING",
  "TAGGING",
];

export const OUTFIT_SOURCES = ["MANUAL", "AI_GENERATED", "SHUFFLED"] as const;
export type OutfitSource = (typeof OUTFIT_SOURCES)[number];

export const LAYOUT_MODES = ["SLOTS", "CANVAS"] as const;
export type LayoutMode = (typeof LAYOUT_MODES)[number];

export const DEFAULT_OCCASIONS = [
  "Everyday",
  "Office",
  "Night Out",
  "Travel",
  "Weekend",
  "Gym / Sport",
  "Formal Event",
  "Rainy Day",
] as const;

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_BATCH_FILES = 20;
export const MAX_HINT_LENGTH = 200;

export const CATEGORY_LABELS: Record<GarmentCategory, string> = {
  TOP: "TOP",
  BOTTOM: "BOTTOM",
  OUTERWEAR: "OUTERWEAR",
  FOOTWEAR: "FOOTWEAR",
  ONE_PIECE: "ONE-PIECE",
  ACCESSORY: "ACCESSORY",
  HEADWEAR: "HEADWEAR",
};

export const FORMALITY_LABELS: Record<Formality, string> = {
  CASUAL: "CASUAL",
  SMART_CASUAL: "SMART CASUAL",
  FORMAL: "FORMAL",
  ATHLETIC: "ATHLETIC",
  LOUNGEWEAR: "LOUNGEWEAR",
};

export const SEASON_LABELS: Record<Season, string> = {
  SPRING: "SPR",
  SUMMER: "SUM",
  AUTUMN: "AUT",
  WINTER: "WIN",
};

export const STATUS_COLORS: Record<ProcessingStatus, { bg: string; fg: string; label: string }> = {
  QUEUED: { bg: "#FFD600", fg: "#0A0A0A", label: "QUEUED" },
  NORMALIZING: { bg: "#FFD600", fg: "#0A0A0A", label: "NORMALIZING" },
  TAGGING: { bg: "#FFD600", fg: "#0A0A0A", label: "TAGGING" },
  READY: { bg: "#00C853", fg: "#0A0A0A", label: "READY" },
  FAILED: { bg: "#FF2A2A", fg: "#FFFFFF", label: "FAILED" },
};
