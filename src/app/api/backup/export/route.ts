import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { getUsageSummary } from "@/lib/ai/usage";
import { buildZipArchive, type ZipEntry } from "@/lib/backup/zip";
import { serializeGarment, serializeOutfit } from "@/lib/domain/schemas";
import { getStorageService, parseMediaUrl } from "@/lib/storage";

export async function GET(request: Request): Promise<NextResponse> {
  const authError = await requireApiAuth(request);
  if (authError) return authError;
  await ensureSqlitePragmas();

  const { searchParams } = new URL(request.url);
  const includeOriginals = searchParams.get("includeOriginals") === "true";

  const [garments, outfits, usage] = await Promise.all([
    prisma.garment.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.outfit.findMany({
      include: { items: { include: { garment: true } } },
      orderBy: { createdAt: "asc" },
    }),
    getUsageSummary(),
  ]);

  const storage = getStorageService();
  const entries: ZipEntry[] = [];
  const addedPaths = new Set<string>();

  const addMediaFile = async (url: string | null | undefined, folder: string) => {
    const parsed = parseMediaUrl(url);
    if (!parsed) return;
    const zipPath = `${folder}/${parsed.filename}`;
    if (addedPaths.has(zipPath)) return;
    const data = await storage.read(parsed.bucket, parsed.filename);
    if (!data) return;
    addedPaths.add(zipPath);
    entries.push({ name: zipPath, data });
  };

  for (const g of garments) {
    await addMediaFile(g.processedImageUrl, "processed");
    if (includeOriginals) {
      await addMediaFile(g.originalImageUrl, "originals");
    }
  }
  for (const o of outfits) {
    await addMediaFile(o.previewUrl, "previews");
  }

  const metadata = {
    app: "WARDROBE//OS",
    backupVersion: 1,
    exportedAt: new Date().toISOString(),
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
