import { prisma, ensureSqlitePragmas } from "../src/lib/db";
import { renderMockRawPhotoJpeg, renderStudioGarmentPng } from "../src/lib/ai/svg-garment";
import { getCanonicalHex } from "../src/lib/domain/colors";
import type { GarmentCategory } from "../src/lib/domain/constants";
import { serializeJsonArray } from "../src/lib/domain/schemas";
import { getAutoArrangeCoords, renderOutfitPreview } from "../src/lib/outfit/preview";
import { getStorageService } from "../src/lib/storage";

interface SeedGarment {
  key: string;
  name: string;
  category: GarmentCategory;
  subcategory: string;
  primaryColor: string;
  secondaryColors: string[];
  seasons: string[];
  formality: string;
  material: string;
  brand: string | null;
  tags: string[];
  notes: string;
}

const SEED_GARMENTS: SeedGarment[] = [
  {
    key: "seed-top-tee-cream",
    name: "Cream Heavyweight Boxy Tee",
    category: "TOP",
    subcategory: "Heavyweight T-Shirt",
    primaryColor: "Cream",
    secondaryColors: [],
    seasons: ["SPRING", "SUMMER", "AUTUMN"],
    formality: "CASUAL",
    material: "100% Organic Cotton (280gsm)",
    brand: "Studio Basic",
    tags: ["boxy", "core", "layering"],
    notes: "Dropped shoulder cut, anchors high-contrast trousers.",
  },
  {
    key: "seed-top-knit-navy",
    name: "Navy Merino Crewneck Knit",
    category: "TOP",
    subcategory: "Crewneck Sweater",
    primaryColor: "Navy",
    secondaryColors: [],
    seasons: ["AUTUMN", "WINTER", "SPRING"],
    formality: "SMART_CASUAL",
    material: "Extra-fine Merino Wool",
    brand: null,
    tags: ["knitwear", "minimal", "office"],
    notes: "Smooth drape under structured outerwear.",
  },
  {
    key: "seed-top-shirt-gray",
    name: "Charcoal Brushed Overshirt",
    category: "TOP",
    subcategory: "Heavy Flannel Shirt",
    primaryColor: "Gray",
    secondaryColors: ["Black"],
    seasons: ["AUTUMN", "WINTER", "SPRING"],
    formality: "CASUAL",
    material: "Brushed Cotton Twill",
    brand: "Archive Work",
    tags: ["texture", "midlayer", "workwear"],
    notes: "Works open over a tee or buttoned solo.",
  },
  {
    key: "seed-outer-jacket-olive",
    name: "Olive Utility Field Jacket",
    category: "OUTERWEAR",
    subcategory: "Chore / Field Jacket",
    primaryColor: "Olive",
    secondaryColors: ["Black"],
    seasons: ["SPRING", "AUTUMN"],
    formality: "CASUAL",
    material: "Waxed Cotton Canvas",
    brand: "Field Dept.",
    tags: ["utility", "weather", "workwear"],
    notes: "Four patch pockets, water-resistant finish.",
  },
  {
    key: "seed-outer-coat-black",
    name: "Black Structured Wool Overcoat",
    category: "OUTERWEAR",
    subcategory: "Overcoat",
    primaryColor: "Black",
    secondaryColors: [],
    seasons: ["AUTUMN", "WINTER"],
    formality: "FORMAL",
    material: "Recycled Wool Blend",
    brand: "Atelier 09",
    tags: ["tailored", "outerlayer", "night"],
    notes: "Sharp boxy shoulder for evening and office looks.",
  },
  {
    key: "seed-bottom-trouser-black",
    name: "Black Wide Pleated Trousers",
    category: "BOTTOM",
    subcategory: "Pleated Trousers",
    primaryColor: "Black",
    secondaryColors: [],
    seasons: ["SPRING", "SUMMER", "AUTUMN", "WINTER"],
    formality: "SMART_CASUAL",
    material: "Tropical Wool Blend",
    brand: "Atelier 09",
    tags: ["wide-leg", "pleated", "versatile"],
    notes: "Single break over low-top sneakers or loafers.",
  },
  {
    key: "seed-bottom-chino-beige",
    name: "Beige Relaxed Twill Chinos",
    category: "BOTTOM",
    subcategory: "Relaxed Chinos",
    primaryColor: "Beige",
    secondaryColors: [],
    seasons: ["SPRING", "SUMMER", "AUTUMN"],
    formality: "SMART_CASUAL",
    material: "Garment-Dyed Cotton",
    brand: "Studio Basic",
    tags: ["earth-tone", "everyday", "straight"],
    notes: "Pairs effortlessly with navy, olive, and cream.",
  },
  {
    key: "seed-bottom-denim-blue",
    name: "Blue Straight Selvedge Denim",
    category: "BOTTOM",
    subcategory: "Straight Jeans",
    primaryColor: "Blue",
    secondaryColors: [],
    seasons: ["SPRING", "SUMMER", "AUTUMN", "WINTER"],
    formality: "CASUAL",
    material: "14oz Japanese Selvedge Denim",
    brand: "Kuro Mill",
    tags: ["denim", "selvedge", "daily"],
    notes: "Mid-rise straight cut with clean fade.",
  },
  {
    key: "seed-onepiece-dress-burgundy",
    name: "Burgundy Column Midi Dress",
    category: "ONE_PIECE",
    subcategory: "Midi Dress",
    primaryColor: "Burgundy",
    secondaryColors: [],
    seasons: ["SPRING", "SUMMER", "AUTUMN"],
    formality: "SMART_CASUAL",
    material: "Crisp Cotton Poplin",
    brand: "Forme",
    tags: ["statement", "column", "minimal"],
    notes: "Standalone piece that layers well under black overcoat.",
  },
  {
    key: "seed-footwear-sneaker-white",
    name: "White Low-Top Court Sneakers",
    category: "FOOTWEAR",
    subcategory: "Low-Top Sneakers",
    primaryColor: "White",
    secondaryColors: ["Gray"],
    seasons: ["SPRING", "SUMMER", "AUTUMN"],
    formality: "CASUAL",
    material: "Full-Grain Calf Leather",
    brand: "Mono Lab",
    tags: ["clean", "court", "daily"],
    notes: "Minimal stitch lines with off-white rubber cupsole.",
  },
  {
    key: "seed-headwear-cap-navy",
    name: "Navy 6-Panel Twill Cap",
    category: "HEADWEAR",
    subcategory: "Baseball Cap",
    primaryColor: "Navy",
    secondaryColors: ["White"],
    seasons: ["SPRING", "SUMMER", "AUTUMN"],
    formality: "CASUAL",
    material: "Heavy Cotton Twill",
    brand: "Field Dept.",
    tags: ["sun", "sport", "weekend"],
    notes: "Unstructured crown with matte strap hardware.",
  },
  {
    key: "seed-acc-tote-brown",
    name: "Brown Waxed Canvas Utility Tote",
    category: "ACCESSORY",
    subcategory: "Tote Bag",
    primaryColor: "Brown",
    secondaryColors: ["Black"],
    seasons: ["SPRING", "SUMMER", "AUTUMN", "WINTER"],
    formality: "CASUAL",
    material: "Waxed Canvas & Bridle Leather",
    brand: "Archive Work",
    tags: ["carryall", "travel", "work"],
    notes: "Fits 16-inch laptop and daily studio essentials.",
  },
];

async function main() {
  await ensureSqlitePragmas();
  const force = process.argv.includes("--force");
  const existingCount = await prisma.garment.count();

  if (existingCount > 0 && !force) {
    console.log(
      `Database already has ${existingCount} garment(s). Skipping seed (pass --force to re-seed).`
    );
    return;
  }

  if (force) {
    console.log("--force specified: clearing existing garments and outfits...");
    await prisma.outfitItem.deleteMany();
    await prisma.outfit.deleteMany();
    await prisma.garment.deleteMany();
  }

  const storage = getStorageService();
  const idByKey = new Map<string, string>();

  for (const item of SEED_GARMENTS) {
    const hex = getCanonicalHex(item.primaryColor);
    const rawBuf = await renderMockRawPhotoJpeg(item.category, hex);
    const studioBuf = await renderStudioGarmentPng(item.category, hex);

    const originalImageUrl = await storage.save("originals", `${item.key}.jpg`, rawBuf);
    const processedImageUrl = await storage.save("processed", `${item.key}.png`, studioBuf);

    const created = await prisma.garment.create({
      data: {
        name: item.name,
        category: item.category,
        subcategory: item.subcategory,
        primaryColor: item.primaryColor,
        colorHex: hex,
        secondaryColors: serializeJsonArray(item.secondaryColors),
        seasons: serializeJsonArray(item.seasons),
        formality: item.formality,
        material: item.material,
        brand: item.brand,
        tags: serializeJsonArray(item.tags),
        notes: item.notes,
        originalImageUrl,
        processedImageUrl,
        processingStatus: "READY",
        processingError: null,
        isArchived: false,
      },
    });
    idByKey.set(item.key, created.id);
  }

  const sampleOutfits = [
    {
      name: "Studio Field Uniform",
      occasion: "Everyday",
      seasons: ["SPRING", "AUTUMN"],
      source: "MANUAL",
      layoutMode: "CANVAS",
      aiRationale: null,
      notes: "Core high-contrast daily uniform.",
      picks: [
        { key: "seed-top-tee-cream", slot: "TOP" },
        { key: "seed-outer-jacket-olive", slot: "OUTERWEAR" },
        { key: "seed-bottom-trouser-black", slot: "BOTTOM" },
        { key: "seed-footwear-sneaker-white", slot: "FOOTWEAR" },
        { key: "seed-acc-tote-brown", slot: "ACCESSORY" },
      ],
    },
    {
      name: "Coastal Neutrals Spin",
      occasion: "Weekend",
      seasons: ["SPRING", "SUMMER"],
      source: "SHUFFLED",
      layoutMode: "SLOTS",
      aiRationale: null,
      notes: "Auto-balanced earth and navy palette.",
      picks: [
        { key: "seed-headwear-cap-navy", slot: "HEADWEAR" },
        { key: "seed-top-knit-navy", slot: "TOP" },
        { key: "seed-bottom-chino-beige", slot: "BOTTOM" },
        { key: "seed-footwear-sneaker-white", slot: "FOOTWEAR" },
      ],
    },
    {
      name: "Monochrome Evening Layer",
      occasion: "Night Out",
      seasons: ["AUTUMN", "WINTER"],
      source: "AI_GENERATED",
      layoutMode: "CANVAS",
      aiRationale:
        "Deep burgundy adds a single intentional focal point against a razor-sharp black wool overcoat and crisp white low-tops.",
      notes: null,
      picks: [
        { key: "seed-onepiece-dress-burgundy", slot: "ONE_PIECE" },
        { key: "seed-outer-coat-black", slot: "OUTERWEAR" },
        { key: "seed-footwear-sneaker-white", slot: "FOOTWEAR" },
        { key: "seed-acc-tote-brown", slot: "ACCESSORY" },
      ],
    },
  ];

  for (const outfitDef of sampleOutfits) {
    const slotCounts = new Map<string, number>();
    const itemsData = outfitDef.picks
      .map((p) => {
        const garmentId = idByKey.get(p.key);
        if (!garmentId) return null;
        const idx = slotCounts.get(p.slot) ?? 0;
        slotCounts.set(p.slot, idx + 1);
        const coords = getAutoArrangeCoords(p.slot, idx);
        return {
          garmentId,
          slot: p.slot,
          posX: coords.posX,
          posY: coords.posY,
          scale: coords.scale,
          zIndex: coords.zIndex,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const outfit = await prisma.outfit.create({
      data: {
        name: outfitDef.name,
        occasion: outfitDef.occasion,
        seasons: serializeJsonArray(outfitDef.seasons),
        notes: outfitDef.notes,
        source: outfitDef.source,
        aiRationale: outfitDef.aiRationale,
        layoutMode: outfitDef.layoutMode,
        items: { create: itemsData },
      },
    });

    await renderOutfitPreview(outfit.id);
  }

  console.log(`Seeded ${SEED_GARMENTS.length} studio garments and ${sampleOutfits.length} outfits.`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
