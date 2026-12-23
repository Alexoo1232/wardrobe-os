import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import {
  OutfitCreateSchema,
  parseJsonArray,
  serializeJsonArray,
  serializeOutfit,
} from "@/lib/domain/schemas";
import { renderOutfitPreview } from "@/lib/outfit/preview";

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const userId = auth.user.id;
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
  const source = searchParams.get("source")?.trim().toUpperCase() ?? "";
  const season = searchParams.get("season")?.trim().toUpperCase() ?? "";
  const occasion = searchParams.get("occasion")?.trim().toLowerCase() ?? "";

  const where: Prisma.OutfitWhereInput = { userId };
  if (source && source !== "ALL") where.source = source;

  const rows = await prisma.outfit.findMany({
    where,
    include: { items: { include: { garment: true } } },
    orderBy: { createdAt: "desc" },
  });

  let filtered = rows;
  if (season && season !== "ALL") {
    filtered = filtered.filter((o) => parseJsonArray(o.seasons).includes(season));
  }
  if (occasion && occasion !== "all") {
    filtered = filtered.filter((o) => (o.occasion ?? "").toLowerCase().includes(occasion));
  }
  if (q) {
    filtered = filtered.filter((o) => {
      const text = [
        o.name,
        o.occasion ?? "",
        o.notes ?? "",
        o.aiRationale ?? "",
        ...o.items.map((i) => i.garment.name),
      ]
        .join(" ")
        .toLowerCase();
      return text.includes(q);
    });
  }

  return NextResponse.json({
    items: filtered.map(serializeOutfit),
    totalCount: filtered.length,
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = OutfitCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const uniqueIds = Array.from(new Set(data.items.map((i) => i.garmentId)));
  // Strictly enforce ownership: only garments owned by auth.user.id can be added
  const foundGarments = await prisma.garment.findMany({
    where: { id: { in: uniqueIds }, userId: auth.user.id },
    select: { id: true },
  });
  const foundSet = new Set(foundGarments.map((g) => g.id));
  const validItems = data.items.filter((i) => foundSet.has(i.garmentId));

  if (validItems.length === 0) {
    return NextResponse.json(
      { error: "None of the selected garments belong to your closet." },
      { status: 400 }
    );
  }

  const created = await prisma.outfit.create({
    data: {
      userId: auth.user.id,
      name: data.name,
      occasion: data.occasion ?? null,
      seasons: serializeJsonArray(data.seasons),
      notes: data.notes ?? null,
      source: data.source,
      aiRationale: data.aiRationale ?? null,
      layoutMode: data.layoutMode,
      items: {
        create: validItems.map((it, idx) => ({
          garmentId: it.garmentId,
          slot: it.slot,
          posX: it.posX,
          posY: it.posY,
          scale: it.scale,
          zIndex: it.zIndex || idx + 1,
        })),
      },
    },
    include: { items: { include: { garment: true } } },
  });

  try {
    const previewUrl = await renderOutfitPreview(created.id);
    if (previewUrl) created.previewUrl = previewUrl;
  } catch (err) {
    console.warn("[POST /api/outfits] Preview render failed:", err);
  }

  return NextResponse.json({ outfit: serializeOutfit(created) }, { status: 201 });
}
