import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { normalizeColorName } from "@/lib/domain/colors";
import { ACTIVE_PROCESSING_STATUSES, GARMENT_CATEGORIES } from "@/lib/domain/constants";
import { parseJsonArray, serializeGarment } from "@/lib/domain/schemas";
import { POST as uploadPost } from "./upload/route";

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const userId = auth.user.id;
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
  const category = searchParams.get("category")?.trim().toUpperCase() ?? "";
  const season = searchParams.get("season")?.trim().toUpperCase() ?? "";
  const formality = searchParams.get("formality")?.trim().toUpperCase() ?? "";
  const color = searchParams.get("color")?.trim() ?? "";
  const assetTier = searchParams.get("assetTier")?.trim().toUpperCase() ?? "";
  const status = searchParams.get("status")?.trim().toUpperCase() ?? "";
  const archivedParam = searchParams.get("archived")?.trim().toLowerCase() ?? "false";
  const sort = searchParams.get("sort")?.trim().toLowerCase() ?? "newest";

  const where: Prisma.GarmentWhereInput = { userId };
  if (archivedParam === "true") where.isArchived = true;
  else if (archivedParam !== "all") where.isArchived = false;

  if (category && category !== "ALL") where.category = category;
  if (formality && formality !== "ALL") where.formality = formality;
  if (color && color !== "ALL") where.primaryColor = normalizeColorName(color);
  if (status && status !== "ALL") where.processingStatus = status;
  if (assetTier === "AI_STUDIO") {
    where.assetTier = { in: ["AI_STUDIO_PUTER", "AI_STUDIO_CREDITS"] };
  } else if (assetTier && assetTier !== "ALL") {
    where.assetTier = assetTier;
  }

  let orderBy: Prisma.GarmentOrderByWithRelationInput = { createdAt: "desc" };
  if (sort === "oldest") orderBy = { createdAt: "asc" };
  else if (sort === "name") orderBy = { name: "asc" };
  else if (sort === "category") orderBy = { category: "asc" };
  else if (sort === "color") orderBy = { primaryColor: "asc" };
  else if (sort === "brand") orderBy = { brand: "asc" };

  const [allNonArchived, rows, activeJobsCount] = await Promise.all([
    prisma.garment.findMany({
      where: { userId, isArchived: false },
      select: { category: true },
    }),
    prisma.garment.findMany({ where, orderBy }),
    prisma.garment.count({
      where: { userId, processingStatus: { in: [...ACTIVE_PROCESSING_STATUSES] } },
    }),
  ]);

  const countsByCategory: Record<string, number> = { ALL: allNonArchived.length };
  for (const cat of GARMENT_CATEGORIES) countsByCategory[cat] = 0;
  for (const r of allNonArchived) {
    countsByCategory[r.category] = (countsByCategory[r.category] ?? 0) + 1;
  }

  let filtered = rows;
  if (season && season !== "ALL") {
    const requestedSeasons = season.split(",").map((s) => s.trim()).filter(Boolean);
    filtered = filtered.filter((g) => {
      const gSeasons = parseJsonArray(g.seasons);
      return requestedSeasons.some((rs) => gSeasons.includes(rs));
    });
  }
  if (q) {
    filtered = filtered.filter((g) => {
      const haystack = [
        g.name,
        g.category,
        g.subcategory ?? "",
        g.primaryColor,
        g.brand ?? "",
        g.material ?? "",
        g.notes ?? "",
        ...parseJsonArray(g.tags),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  return NextResponse.json({
    items: filtered.map(serializeGarment),
    totalCount: filtered.length,
    activeJobsCount,
    countsByCategory,
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  return uploadPost(request);
}
