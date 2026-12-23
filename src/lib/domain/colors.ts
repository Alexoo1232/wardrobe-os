export const CANONICAL_COLORS = [
  { name: "BLACK", label: "Black", hex: "#111111", group: "neutral", hue: -1 },
  { name: "WHITE", label: "White", hex: "#F8F8F6", group: "neutral", hue: -1 },
  { name: "GRAY", label: "Gray", hex: "#8E8E8E", group: "neutral", hue: -1 },
  { name: "CHARCOAL", label: "Charcoal", hex: "#3B3E42", group: "neutral", hue: -1 },
  { name: "NAVY", label: "Navy", hex: "#1D2B44", group: "neutral", hue: 220 },
  { name: "BLUE", label: "Blue", hex: "#2F66A9", group: "cool", hue: 210 },
  { name: "BEIGE", label: "Beige", hex: "#D6C5A9", group: "earth", hue: 38 },
  { name: "BROWN", label: "Brown", hex: "#6E4B3A", group: "earth", hue: 22 },
  { name: "OLIVE", label: "Olive", hex: "#5C6442", group: "earth", hue: 78 },
  { name: "GREEN", label: "Green", hex: "#2E6B47", group: "cool", hue: 145 },
  { name: "RED", label: "Red", hex: "#C92A2A", group: "warm", hue: 0 },
  { name: "BURGUNDY", label: "Burgundy", hex: "#6D1D2B", group: "warm", hue: 348 },
  { name: "ORANGE", label: "Orange", hex: "#D95D24", group: "warm", hue: 20 },
  { name: "YELLOW", label: "Yellow", hex: "#D9B526", group: "warm", hue: 48 },
  { name: "PURPLE", label: "Purple", hex: "#5E4278", group: "cool", hue: 272 },
  { name: "PINK", label: "Pink", hex: "#D98A9E", group: "warm", hue: 342 },
  { name: "MULTICOLOR", label: "Multicolor", hex: "#FF3B00", group: "multi", hue: -2 },
] as const;

export type CanonicalColorName = (typeof CANONICAL_COLORS)[number]["name"];

export const CANONICAL_COLOR_NAMES = CANONICAL_COLORS.map(
  (c) => c.name
) as readonly CanonicalColorName[];

const COLOR_MAP = new Map<string, (typeof CANONICAL_COLORS)[number]>(
  CANONICAL_COLORS.map((c) => [c.name, c])
);

const COLOR_ALIASES: Record<string, CanonicalColorName> = {
  obsidian: "BLACK",
  jet: "BLACK",
  onyx: "BLACK",
  snow: "WHITE",
  chalk: "WHITE",
  ivory: "WHITE",
  cream: "BEIGE",
  ecru: "BEIGE",
  "off-white": "WHITE",
  offwhite: "WHITE",
  bone: "BEIGE",
  grey: "GRAY",
  silver: "GRAY",
  ash: "GRAY",
  heather: "GRAY",
  graphite: "CHARCOAL",
  slate: "CHARCOAL",
  anthracite: "CHARCOAL",
  midnight: "NAVY",
  indigo: "NAVY",
  denim: "BLUE",
  cobalt: "BLUE",
  sky: "BLUE",
  teal: "BLUE",
  cyan: "BLUE",
  azure: "BLUE",
  camel: "BEIGE",
  sand: "BEIGE",
  tan: "BEIGE",
  khaki: "BEIGE",
  taupe: "BEIGE",
  stone: "BEIGE",
  oat: "BEIGE",
  espresso: "BROWN",
  chocolate: "BROWN",
  chestnut: "BROWN",
  mocha: "BROWN",
  cognac: "BROWN",
  sage: "OLIVE",
  moss: "OLIVE",
  army: "OLIVE",
  emerald: "GREEN",
  forest: "GREEN",
  mint: "GREEN",
  maroon: "BURGUNDY",
  wine: "BURGUNDY",
  oxblood: "BURGUNDY",
  plum: "BURGUNDY",
  crimson: "RED",
  scarlet: "RED",
  rust: "ORANGE",
  terracotta: "ORANGE",
  coral: "ORANGE",
  amber: "YELLOW",
  mustard: "YELLOW",
  gold: "YELLOW",
  ochre: "YELLOW",
  rose: "PINK",
  blush: "PINK",
  magenta: "PINK",
  lavender: "PURPLE",
  violet: "PURPLE",
  lilac: "PURPLE",
  multi: "MULTICOLOR",
  plaid: "MULTICOLOR",
  striped: "MULTICOLOR",
  floral: "MULTICOLOR",
};

export function normalizeColorName(raw: string | null | undefined): CanonicalColorName {
  if (!raw) return "BLACK";
  const upper = raw.trim().toUpperCase();
  if (COLOR_MAP.has(upper)) return upper as CanonicalColorName;

  const lower = raw.trim().toLowerCase();
  if (COLOR_ALIASES[lower]) return COLOR_ALIASES[lower];

  for (const [alias, canonical] of Object.entries(COLOR_ALIASES)) {
    if (lower.includes(alias)) return canonical;
  }
  for (const color of CANONICAL_COLORS) {
    if (lower.includes(color.name.toLowerCase())) return color.name;
  }
  return "BLACK";
}

export function getCanonicalHex(name: string | null | undefined): string {
  const canonical = normalizeColorName(name);
  return COLOR_MAP.get(canonical)?.hex ?? "#111111";
}

export function getCanonicalColorLabel(name: string | null | undefined): string {
  const canonical = normalizeColorName(name);
  return COLOR_MAP.get(canonical)?.label ?? canonical;
}

const NEUTRALS = new Set<CanonicalColorName>(["BLACK", "WHITE", "GRAY", "CHARCOAL", "NAVY"]);
const EARTH_TONES = new Set<CanonicalColorName>(["BROWN", "BEIGE", "OLIVE"]);

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Lightweight 0..100 color harmony scorer over the closed 17-color canonical palette.
 * Combines neutral anchoring, monochrome/tonal pairings, earth-tone affinity,
 * analogous (<= 45 deg) and complementary (~150-180 deg) hue distances.
 */
export function scoreColorHarmony(rawColors: string[]): number {
  if (rawColors.length === 0) return 50;
  const colors = rawColors.map((c) => normalizeColorName(c));
  const unique = Array.from(new Set(colors));

  if (unique.length === 1) return 92; // Crisp monochrome

  let score = 60;
  const neutrals = unique.filter((c) => NEUTRALS.has(c));
  const earth = unique.filter((c) => EARTH_TONES.has(c));
  const chromatic = unique.filter((c) => !NEUTRALS.has(c) && !EARTH_TONES.has(c) && c !== "MULTICOLOR");
  const hasMulti = unique.includes("MULTICOLOR");

  if (neutrals.length >= 1) score += 12;
  if (neutrals.length >= 2) score += 8;

  const has = (c: CanonicalColorName) => unique.includes(c);
  if (has("BLACK") && has("WHITE")) score += 8;
  if (has("NAVY") && (has("WHITE") || has("BEIGE") || has("GRAY"))) score += 10;
  if (has("OLIVE") && (has("BEIGE") || has("BROWN") || has("BLACK") || has("WHITE"))) score += 10;
  if (has("BROWN") && (has("BEIGE") || has("BLUE") || has("WHITE"))) score += 8;

  if (earth.length >= 2 && chromatic.length === 0) score += 10;

  // Single intentional accent against neutrals
  if (chromatic.length === 1 && neutrals.length >= 1) score += 10;

  // Two chromatic colors: evaluate analogous vs complementary distance
  if (chromatic.length === 2) {
    const h1 = COLOR_MAP.get(chromatic[0])?.hue ?? -1;
    const h2 = COLOR_MAP.get(chromatic[1])?.hue ?? -1;
    if (h1 >= 0 && h2 >= 0) {
      const dist = hueDistance(h1, h2);
      if (dist <= 45) score += 6; // Analogous
      else if (dist >= 150) score += 4; // Complementary
      else score -= 12; // Mid-wheel clash
    }
  }

  if (chromatic.length >= 3) score -= 28;
  if (hasMulti && chromatic.length >= 1) score -= 14;
  if (has("BLACK") && has("NAVY") && !has("WHITE") && !has("GRAY") && !has("BEIGE")) score -= 6;
  if (unique.length >= 5) score -= 10;

  return Math.max(0, Math.min(100, score));
}
