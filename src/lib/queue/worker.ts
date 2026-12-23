import { prisma } from "@/lib/db";
import { getAiProvider, isMockAiMode } from "@/lib/ai";
import { recordAiUsage } from "@/lib/ai/usage";
import { serializeJsonArray } from "@/lib/domain/schemas";
import { getMimeTypeFromFilename, getStorageService } from "@/lib/storage";

declare global {
  var __wardrobeTagQueue: TaggingQueue | undefined;
}

/**
 * Lightweight background tagging queue for optional async auto-tagging
 * after a free in-browser cutout upload completes.
 */
class TaggingQueue {
  private readonly maxConcurrency = 2;
  private activeCount = 0;
  private readonly pending: string[] = [];
  private readonly activeIds = new Set<string>();

  enqueueTag(garmentId: string): void {
    if (!this.pending.includes(garmentId) && !this.activeIds.has(garmentId)) {
      this.pending.push(garmentId);
    }
    this.drain();
  }

  async recoverInterruptedJobs(): Promise<number> {
    try {
      const stuck = await prisma.garment.findMany({
        where: { processingStatus: { in: ["QUEUED", "TAGGING"] } },
        select: { id: true },
      });
      for (const row of stuck) {
        this.enqueueTag(row.id);
      }
      return stuck.length;
    } catch {
      return 0;
    }
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const garmentId = this.pending.shift();
      if (!garmentId) break;
      this.activeCount++;
      this.activeIds.add(garmentId);
      void this.runTag(garmentId).finally(() => {
        this.activeCount--;
        this.activeIds.delete(garmentId);
        this.drain();
      });
    }
  }

  private async runTag(garmentId: string): Promise<void> {
    const storage = getStorageService();
    const ai = getAiProvider();
    try {
      const garment = await prisma.garment.findUnique({ where: { id: garmentId } });
      if (!garment) return;

      await prisma.garment.update({
        where: { id: garment.id },
        data: { processingStatus: "TAGGING", processingError: null },
      });

      const imgUrl = garment.activeImageUrl || garment.cutoutImageUrl || garment.originalImageUrl;
      const bytes = await storage.readByUrl(imgUrl, garment.userId);
      if (!bytes) {
        await prisma.garment.update({
          where: { id: garment.id },
          data: { processingStatus: "READY", processingError: null },
        });
        return;
      }

      const tags = await ai.tagGarment({
        imageBuffer: bytes,
        mimeType: getMimeTypeFromFilename(imgUrl),
        filenameHint: garment.name,
      });

      await recordAiUsage({
        userId: garment.userId,
        kind: "TAG",
        model: process.env.AI_TEXT_MODEL?.trim() || "gemini-helium",
        units: 1,
        isMock: isMockAiMode(),
        garmentId: garment.id,
      });

      await prisma.garment.update({
        where: { id: garment.id },
        data: {
          name: tags.name,
          category: tags.category,
          subcategory: tags.subcategory ?? null,
          primaryColor: tags.primaryColor,
          colorHex: tags.colorHex,
          secondaryColors: serializeJsonArray(tags.secondaryColors),
          seasons: serializeJsonArray(tags.seasons),
          formality: tags.formality,
          material: tags.material ?? null,
          brand: tags.brand ?? null,
          tags: serializeJsonArray(tags.tags),
          processingStatus: "READY",
          processingError: null,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await prisma.garment
        .update({
          where: { id: garmentId },
          // Keep garment immediately usable even if optional tagging hits rate limit / no key
          data: { processingStatus: "READY", processingError: msg.slice(0, 400) },
        })
        .catch(() => {});
    }
  }
}

export function getQueue(): TaggingQueue {
  if (!globalThis.__wardrobeTagQueue) {
    globalThis.__wardrobeTagQueue = new TaggingQueue();
  }
  return globalThis.__wardrobeTagQueue;
}
