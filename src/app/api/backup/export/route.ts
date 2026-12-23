import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { getUsageSummary } from "@/lib/ai/usage";
import { buildZipArchive, type ZipEntry } from "@/lib/backup/zip";
import { serializeGarment, serializeOutfit } from "@/lib/domain/schemas";
import { getStorageService, parseMediaUrl } from "@/lib/storage";

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const userId = auth.user.id;
  const { searchParams } = new URL(request.url);
  const includeOriginals = searchParams.get("includeOriginals") === "true";

  const [garments, outfits, usage] = await Promise.all([
    prisma.garment.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.outfit.findMany({
      where: { userId },
      include: { items: { include: { garment: true } } },
      orderBy: { createdAt: "asc" },
    }),
    getUsageSummary(userId),
  ]);

  const storage = getStorageService();
  const entries: ZipEntry[] = [];
  const addedPaths = new Set<string>();

  const addMediaFile = async (url: string | null | undefined, folder: string) => {
    const parsed = parseMediaUrl(url);
    if (!parsed || parsed.userId !== userId) return;
    const zipPath = `${folder}/${parsed.filename}`;
    if (addedPaths.has(zipPath)) return;
    const data = await storage.read(userId, parsed.bucket, parsed.filename);
    if (!data) return;
    addedPaths.add(zipPath);
    entries.push({ name: zipPath, data });
  };

  for (const g of garments) {
    await addMediaFile(g.cutoutImageUrl, "cutouts");
    await addMediaFile(g.studioImageUrl, "studio");
    if (includeOriginals) {
      await addMediaFile(g.originalImageUrl, "originals");
    }
  }
  for (const o of outfits) {
    await addMediaFile(o.previewUrl, "previews");
  }

  const metadata = {
    app: "WARDROBE//OS",
    backupVersion: 2,
    exportedAt: new Date().toISOString(),
    userEmail: auth.user.email,
    includeOriginals,
    counts: {
      garments: garments.length,
      outfits: outfits.length,
      files: entries.length,
    },
    garments: garments.map(serializeGarment),
    outfits: outfits.map(serializeOutfit),
    usage,
  };

  entries.unshift({
    name: "metadata.json",
    data: Buffer.from(JSON.stringify(metadata, null, 2), "utf8"),
  });

  const zipBuffer = buildZipArchive(entries);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `wardrobe-os-backup-${dateStamp}.zip`;

  return new NextResponse(new Uint8Array(zipBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(zipBuffer.byteLength),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
