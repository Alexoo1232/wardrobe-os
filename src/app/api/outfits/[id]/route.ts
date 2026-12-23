import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { OutfitUpdateSchema, serializeJsonArray, serializeOutfit } from "@/lib/domain/schemas";
import { renderOutfitPreview } from "@/lib/outfit/preview";
import { getStorageService } from "@/lib/storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const { id } = await context.params;
  const outfit = await prisma.outfit.findFirst({
    where: { id, userId: auth.user.id },
    include: { items: { include: { garment: true } } },
  });

  if (!outfit) {
    return NextResponse.json({ error: "Outfit not found." }, { status: 404 });
  }

  return NextResponse.json({ outfit: serializeOutfit(outfit) });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const { id } = await context.params;
  const existing = await prisma.outfit.findFirst({ where: { id, userId: auth.user.id } });
  if (!existing) {
    return NextResponse.json({ error: "Outfit not found." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = OutfitUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const data = parsed.data;

  const updated = await prisma.$transaction(async (tx) => {
    if (data.items) {
      const uniqueIds = Array.from(new Set(data.items.map((i) => i.garmentId)));
      const found = await tx.garment.findMany({
        where: { id: { in: uniqueIds }, userId: auth.user.id },
        select: { id: true },
      });
      const foundSet = new Set(found.map((g) => g.id));
      const validItems = data.items.filter((i) => foundSet.has(i.garmentId));

      await tx.outfitItem.deleteMany({ where: { outfitId: id } });
      await tx.outfitItem.createMany({
        data: validItems.map((it, idx) => ({
          outfitId: id,
          garmentId: it.garmentId,
          slot: it.slot,
          posX: it.posX,
          posY: it.posY,
          scale: it.scale,
          zIndex: it.zIndex || idx + 1,
        })),
      });
    }

    return tx.outfit.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.occasion !== undefined ? { occasion: data.occasion } : {}),
        ...(data.seasons !== undefined ? { seasons: serializeJsonArray(data.seasons) } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.source !== undefined ? { source: data.source } : {}),
        ...(data.aiRationale !== undefined ? { aiRationale: data.aiRationale } : {}),
        ...(data.layoutMode !== undefined ? { layoutMode: data.layoutMode } : {}),
      },
      include: { items: { include: { garment: true } } },
    });
  });

  if (data.items || data.layoutMode) {
    try {
      const previewUrl = await renderOutfitPreview(id);
      if (previewUrl) updated.previewUrl = previewUrl;
    } catch (err) {
      console.warn("[PATCH /api/outfits/[id]] Preview render failed:", err);
    }
  }

  return NextResponse.json({ outfit: serializeOutfit(updated) });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const { id } = await context.params;
  const existing = await prisma.outfit.findFirst({ where: { id, userId: auth.user.id } });
  if (!existing) {
    return NextResponse.json({ error: "Outfit not found." }, { status: 404 });
  }

  await prisma.outfit.delete({ where: { id: existing.id } });
  if (existing.previewUrl) {
    await getStorageService().deleteByUrl(existing.previewUrl, auth.user.id).catch(() => {});
  }

  return NextResponse.json({ deletedId: id });
}
