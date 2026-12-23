import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { getCanonicalHex, normalizeColorName } from "@/lib/domain/colors";
import {
  GarmentUpdateSchema,
  serializeGarment,
  serializeJsonArray,
} from "@/lib/domain/schemas";
import { refreshOutfitsByIds, refreshOutfitsForGarment } from "@/lib/outfit/preview";
import { getStorageService } from "@/lib/storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const { id } = await context.params;
  const garment = await prisma.garment.findFirst({
    where: { id, userId: auth.user.id },
    include: {
      outfitItems: {
        include: {
          outfit: {
            select: { id: true, name: true, previewUrl: true, occasion: true, source: true },
          },
        },
      },
    },
  });

  if (!garment) {
    return NextResponse.json({ error: "Garment not found." }, { status: 404 });
  }

  const linkedOutfitsMap = new Map<
    string,
    { id: string; name: string; previewUrl: string | null; occasion: string | null; source: string }
  >();
  for (const oi of garment.outfitItems) {
    linkedOutfitsMap.set(oi.outfit.id, oi.outfit);
  }

  return NextResponse.json({
    garment: serializeGarment(garment),
    outfits: Array.from(linkedOutfitsMap.values()),
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const { id } = await context.params;
  const existing = await prisma.garment.findFirst({
    where: { id, userId: auth.user.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Garment not found." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = GarmentUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const updateData: Record<string, unknown> = {};
  if (data.name !== undefined) updateData.name = data.name;
  if (data.category !== undefined) updateData.category = data.category;
  if (data.subcategory !== undefined) updateData.subcategory = data.subcategory;
  if (data.primaryColor !== undefined) {
    const canonical = normalizeColorName(data.primaryColor);
    updateData.primaryColor = canonical;
    updateData.colorHex = data.colorHex ?? getCanonicalHex(canonical);
  } else if (data.colorHex !== undefined) {
    updateData.colorHex = data.colorHex;
  }
  if (data.secondaryColors !== undefined) {
    updateData.secondaryColors = serializeJsonArray(
      data.secondaryColors.map((c) => normalizeColorName(c))
    );
  }
  if (data.seasons !== undefined) updateData.seasons = serializeJsonArray(data.seasons);
  if (data.formality !== undefined) updateData.formality = data.formality;
  if (data.material !== undefined) updateData.material = data.material;
  if (data.brand !== undefined) updateData.brand = data.brand;
  if (data.tags !== undefined) updateData.tags = serializeJsonArray(data.tags);
  if (data.notes !== undefined) updateData.notes = data.notes;
  if (data.isArchived !== undefined) updateData.isArchived = data.isArchived;

  let activeImageChanged = false;
  if (data.activeAsset !== undefined) {
    if (data.activeAsset === "STUDIO" && existing.studioImageUrl) {
      updateData.activeImageUrl = existing.studioImageUrl;
      activeImageChanged = existing.activeImageUrl !== existing.studioImageUrl;
    } else if (data.activeAsset === "CUTOUT" && existing.cutoutImageUrl) {
      updateData.activeImageUrl = existing.cutoutImageUrl;
      activeImageChanged = existing.activeImageUrl !== existing.cutoutImageUrl;
    } else if (data.activeAsset === "ORIGINAL") {
      updateData.activeImageUrl = existing.originalImageUrl;
      activeImageChanged = existing.activeImageUrl !== existing.originalImageUrl;
    }
  }

  const updated = await prisma.garment.update({
    where: { id: existing.id },
    data: updateData,
  });

  if (activeImageChanged) {
    await refreshOutfitsForGarment(existing.id);
  }

  return NextResponse.json({ garment: serializeGarment(updated) });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const { id } = await context.params;
  const existing = await prisma.garment.findFirst({
    where: { id, userId: auth.user.id },
    include: { outfitItems: { select: { outfitId: true } } },
  });
  if (!existing) {
    return NextResponse.json({ error: "Garment not found." }, { status: 404 });
  }

  const affectedOutfitIds = Array.from(new Set(existing.outfitItems.map((oi) => oi.outfitId)));

  await prisma.garment.delete({ where: { id: existing.id } });

  const storage = getStorageService();
  await Promise.all([
    storage.deleteByUrl(existing.originalImageUrl, auth.user.id).catch(() => {}),
    storage.deleteByUrl(existing.cutoutImageUrl, auth.user.id).catch(() => {}),
    storage.deleteByUrl(existing.studioImageUrl, auth.user.id).catch(() => {}),
  ]);

  if (affectedOutfitIds.length > 0) {
    await refreshOutfitsByIds(affectedOutfitIds);
  }

  return NextResponse.json({
    deletedId: id,
    affectedOutfits: affectedOutfitIds.length,
    affectedOutfitIds,
  });
}
