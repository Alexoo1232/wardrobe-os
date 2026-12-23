export const CANONICAL_COLORS = [
  { name: "Black", hex: "#111111", group: "neutral" },
  { name: "White", hex: "#F8F8F6", group: "neutral" },
  { name: "Cream", hex: "#E8DFCE", group: "neutral" },
  { name: "Gray", hex: "#808080", group: "neutral" },
  { name: "Navy", hex: "#1D2B44", group: "neutral" },
  { name: "Blue", hex: "#2F66A9", group: "cool" },
  { name: "Brown", hex: "#6E4B3A", group: "earth" },
  { name: "Beige", hex: "#C8B08A", group: "earth" },
  { name: "Olive", hex: "#5C6442", group: "earth" },
  { name: "Green", hex: "#2E6B47", group: "cool" },
  { name: "Burgundy", hex: "#6D1D2B", group: "warm" },
  { name: "Red", hex: "#C92A2A", group: "warm" },
  { name: "Orange", hex: "#D95D24", group: "warm" },
  { name: "Yellow", hex: "#D9B526", group: "warm" },
  { name: "Pink", hex: "#D98A9E", group: "warm" },
  { name: "Purple", hex: "#5E4278", group: "cool" },
] as const;

export type CanonicalColorName = (typeof CANONICAL_COLORS)[number]["name"];

export const CANONICAL_COLOR_NAMES = CANONICAL_COLORS.map((c) => c.name) as readonly CanonicalColorName[];

const COLOR_MAP = new Map<string, (typeof CANONICAL_COLORS)[number]>(
  CANONICAL_COLORS.map((c) => [c.name.toLowerCase(), c])
);

const COLOR_ALIASES: Record<string, CanonicalColorName> = {
  charcoal: "Gray",
  graphite: "Gray",
  slate: "Gray",
  silver: "Gray",
  grey: "Gray",
  ash: "Gray",
  obsidian: "Black",
  jet: "Black",
  onyx: "Black",
  ivory: "Cream",
  ecru: "Cream",
  "off-white": "Cream",
  offwhite: "Cream",
  bone: "Cream",
  chalk: "White",
  snow: "White",
  midnight: "Navy",
  indigo: "Navy",
  denim: "Blue",
  cobalt: "Blue",
  sky: "Blue",
  teal: "Blue",
  cyan: "Blue",
  azure: "Blue",
  camel: "Beige",
  sand: "Beige",
  tan: "Beige",
  khaki: "Beige",
  taupe: "Beige",
  stone: "Beige",
  oat: "Beige",
  espresso: "Brown",
  chocolate: "Brown",
  chestnut: "Brown",
  mocha: "Brown",
  cognac: "Brown",
  rust: "Orange",
  terracotta: "Orange",
  copper: "Orange",
  peach: "Orange",
  coral: "Orange",
  amber: "Yellow",
  mustard: "Yellow",
  gold: "Yellow",
  lemon: "Yellow",
  ochre: "Yellow",
  sage: "Olive",
  moss: "Olive",
  army: "Olive",
  emerald: "Green",
  forest: "Green",
  mint: "Green",
  maroon: "Burgundy",
  wine: "Burgundy",
  oxblood: "Burgundy",
  plum: "Burgundy",
  crimson: "Red",
  scarlet: "Red",
  rose: "Pink",
  blush: "Pink",
  magenta: "Pink",
  lavender: "Purple",
  violet: "Purple",
  lilac: "Purple",
  grape: "Purple",
};

export function normalizeColorName(raw: string | null | undefined): CanonicalColorName {
  if (!raw) return "Black";
  const cleaned = raw.trim().toLowerCase();
  const exact = COLOR_MAP.get(cleaned);
  if (exact) return exact.name;

  if (COLOR_ALIASES[cleaned]) return COLOR_ALIASES[cleaned];

  for (const [alias, canonical] of Object.entries(COLOR_ALIASES)) {
    if (cleaned.includes(alias)) return canonical;
  }
  for (const color of CANONICAL_COLORS) {
    if (cleaned.includes(color.name.toLowerCase())) return color.name;
  }
  return "Black";
}

export function getCanonicalHex(name: string | null | undefined): string {
  const canonical = normalizeColorName(name);
  return COLOR_MAP.get(canonical.toLowerCase())?.hex ?? "#111111";
}

const NEUTRALS = new Set<CanonicalColorName>(["Black", "White", "Cream", "Gray", "Navy"]);
const EARTH_TONES = new Set<CanonicalColorName>(["Brown", "Beige", "Olive", "Cream"]);

/**
 * Lightweight 0..100 color harmony scorer for local [SHUFFLE].
 * Rewards neutral anchors, monochrome/tonal dressing, earth-tone harmony,
 * and a single accent pop; penalizes 3+ saturated clashing hues.
 */
export function scoreColorHarmony(rawColors: string[]): number {
  if (rawColors.length === 0) return 50;
  const colors = rawColors.map((c) => normalizeColorName(c));
  const unique = Array.from(new Set(colors));

  if (unique.length === 1) return 90; // Crisp monochrome

  let score = 60;
  const neutrals = unique.filter((c) => NEUTRALS.has(c));
  const earth = unique.filter((c) => EARTH_TONES.has(c));
  const accents = unique.filter((c) => !NEUTRALS.has(c) && !EARTH_TONES.has(c));

  // Neutral anchor bonus
  if (neutrals.length >= 1) score += 12;
  if (neutrals.length >= 2) score += 8;

  // Classic pairings
  const has = (c: CanonicalColorName) => unique.includes(c);
  if (has("Black") && has("White")) score += 8;
  if (has("Navy") && (has("White") || has("Cream") || has("Beige"))) score += 10;
  if (has("Olive") && (has("Cream") || has("Beige") || has("Brown") || has("Black"))) score += 10;
  if (has("Brown") && (has("Cream") || has("Beige") || has("Blue"))) score += 8;
  if (has("Blue") && (has("White") || has("Gray") || has("Cream"))) score += 6;

  // Earth tone harmony
  if (earth.length >= 2 && accents.length === 0) score += 10;

  // Single pop of accent color against neutrals looks intentional
  if (accents.length === 1 && neutrals.length >= 1) score += 10;

  // Avoid mixing black & navy / black & brown heavily when no bridge neutral exists
  if (has("Black") && has("Navy") && !has("White") && !has("Gray") && !has("Cream")) score -= 6;

  // Penalize too many distinct accent hues clashing
  if (accents.length === 2) score -= 12;
  if (accents.length >= 3) score -= 28;

  // Too many unrelated unique colors overall
  if (unique.length >= 5) score -= 10;

  return Math.max(0, Math.min(100, score));
}
