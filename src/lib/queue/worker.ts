import { prisma } from "@/lib/db";
import { getAiProvider } from "@/lib/ai";
import { StudioBackgroundRemover } from "@/lib/ai/background-removal";
import type { BatchNormalizeItem } from "@/lib/ai/types";
import { ACTIVE_PROCESSING_STATUSES } from "@/lib/domain/constants";
import { serializeJsonArray } from "@/lib/domain/schemas";
import { refreshOutfitsForGarment } from "@/lib/outfit/preview";
import { getMimeTypeFromFilename, getStorageService } from "@/lib/storage";

export type JobMode = "FULL" | "NORMALIZE_ONLY" | "TAG_ONLY";

interface QueueJob {
  garmentId: string;
  mode: JobMode;
  hint?: string;
}

declare global {
  var __wardrobeQueue: WardrobeQueue | undefined;
}

class WardrobeQueue {
  private readonly maxConcurrency = 2;
  private activeCount = 0;
  private readonly pending: QueueJob[] = [];
  private readonly activeIds = new Set<string>();
  private readonly bgRemover = new StudioBackgroundRemover();

  enqueue(garmentId: string, mode: JobMode = "FULL", hint?: string): void {
    // Avoid duplicating identical queued jobs for the same garment
    const existingIdx = this.pending.findIndex((j) => j.garmentId === garmentId);
    if (existingIdx !== -1) {
      this.pending[existingIdx] = { garmentId, mode, hint };
    } else if (!this.activeIds.has(garmentId)) {
      this.pending.push({ garmentId, mode, hint });
    } else {
      this.pending.push({ garmentId, mode, hint });
    }
    this.drain();
  }

  /**
   * Bulk import path using Gemini Batch API (50% off).
   * Falls back seamlessly to per-item Standard API if provider doesn't implement
   * batching or if Batch API submission is rejected.
   */
  enqueueBatch(garmentIds: string[]): void {
    const ai = getAiProvider();
    if (!ai.normalizeGarmentsBatch || garmentIds.length < 2) {
      for (const id of garmentIds) this.enqueue(id, "FULL");
      return;
    }
    void this.runBatchNormalization(garmentIds);
  }

  private async runBatchNormalization(garmentIds: string[]): Promise<void> {
    const storage = getStorageService();
    const ai = getAiProvider();
    if (!ai.normalizeGarmentsBatch) {
      for (const id of garmentIds) this.enqueue(id, "FULL");
      return;
    }

    const batchItems: BatchNormalizeItem[] = [];
    const garmentMap = new Map<string, { name: string; processedImageUrl: string | null }>();

    for (const id of garmentIds) {
      const garment = await prisma.garment.findUnique({ where: { id } });
      if (!garment) continue;
      const originalBytes = await storage.readByUrl(garment.originalImageUrl);
      if (!originalBytes) {
        await prisma.garment.update({
          where: { id },
          data: {
            processingStatus: "FAILED",
            processingError: "Original image file could not be read from private storage.",
          },
        });
        continue;
      }

      garmentMap.set(id, {
        name: garment.name,
        processedImageUrl: garment.processedImageUrl,
      });
      batchItems.push({
        id,
        imageBuffer: originalBytes,
        mimeType: getMimeTypeFromFilename(garment.originalImageUrl),
        categoryHint: garment.category !== "TOP" ? garment.category : null,
        nameHint: garment.name,
      });
    }

    if (batchItems.length === 0) return;

    await prisma.garment.updateMany({
      where: { id: { in: batchItems.map((b) => b.id) } },
      data: { processingStatus: "NORMALIZING", processingError: null },
    });

    try {
      const results = await ai.normalizeGarmentsBatch(batchItems);
      for (const res of results) {
        if (!res.ok) {
          await prisma.garment
            .update({
              where: { id: res.id },
              data: {
                processingStatus: "FAILED",
                processingError: res.error.slice(0, 500),
              },
            })
            .catch(() => {});
          continue;
        }

        try {
          const cutout = await this.bgRemover.remove(res.buffer);
          const filename = `${res.id}-${Date.now()}.png`;
          const oldUrl = garmentMap.get(res.id)?.processedImageUrl;
          const processedUrl = await storage.save("processed", filename, cutout.buffer);

          await prisma.garment.update({
            where: { id: res.id },
            data: {
              processedImageUrl: processedUrl,
              processingStatus: "TAGGING",
              processingError: null,
            },
          });

          if (oldUrl && oldUrl !== processedUrl) {
            await storage.deleteByUrl(oldUrl).catch(() => {});
          }
          await refreshOutfitsForGarment(res.id);

          // Step 2: run minimal-thinking vision tagging on the processed cutout
          this.enqueue(res.id, "TAG_ONLY");
        } catch (itemErr) {
          const msg = itemErr instanceof Error ? itemErr.message : String(itemErr);
          await prisma.garment
            .update({
              where: { id: res.id },
              data: { processingStatus: "FAILED", processingError: msg.slice(0, 500) },
            })
            .catch(() => {});
        }
      }
    } catch (batchErr) {
      console.warn(
        "[WardrobeQueue] Batch API failed; falling back to Standard per-item queue:",
        batchErr instanceof Error ? batchErr.message : String(batchErr)
      );
      for (const b of batchItems) {
        this.enqueue(b.id, "FULL");
      }
    }
  }

  getStats(): { active: number; queued: number } {
    return { active: this.activeCount, queued: this.pending.length };
  }

  async recoverInterruptedJobs(): Promise<number> {
    try {
      const stuck = await prisma.garment.findMany({
        where: { processingStatus: { in: [...ACTIVE_PROCESSING_STATUSES] } },
        select: { id: true, processingStatus: true, processedImageUrl: true },
      });
      for (const row of stuck) {
        const mode: JobMode =
          row.processingStatus === "TAGGING" && row.processedImageUrl ? "TAG_ONLY" : "FULL";
        this.enqueue(row.id, mode);
      }
      if (stuck.length > 0) {
        console.log(`[WardrobeQueue] Recovered ${stuck.length} interrupted garment job(s).`);
      }
      return stuck.length;
    } catch (err) {
      console.warn(
        "[WardrobeQueue] Could not recover interrupted jobs:",
        err instanceof Error ? err.message : String(err)
      );
      return 0;
    }
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const next = this.pending.shift();
      if (!next) break;
      if (this.activeIds.has(next.garmentId)) {
        // Requeue at the back so two workers never race on the same garment
        this.pending.push(next);
        if (this.pending.every((j) => this.activeIds.has(j.garmentId))) break;
        continue;
      }
      this.activeCount++;
      this.activeIds.add(next.garmentId);
      void this.runJob(next).finally(() => {
        this.activeCount--;
        this.activeIds.delete(next.garmentId);
        this.drain();
      });
    }
  }

  private async runJob(job: QueueJob): Promise<void> {
    const storage = getStorageService();
    const ai = getAiProvider();

    try {
      const garment = await prisma.garment.findUnique({ where: { id: job.garmentId } });
      if (!garment) return;

      const originalBytes = await storage.readByUrl(garment.originalImageUrl);
      if (!originalBytes) {
        await prisma.garment.update({
          where: { id: garment.id },
          data: {
            processingStatus: "FAILED",
            processingError: "Original image file could not be read from private storage.",
          },
        });
        return;
      }

      const originalMime = getMimeTypeFromFilename(garment.originalImageUrl);
      let processedUrl = garment.processedImageUrl;
      let latestProcessedBytes: Buffer | null = null;

      // STEP 1: Normalize + Cutout (persist processedImageUrl immediately on success!)
      if (job.mode === "FULL" || job.mode === "NORMALIZE_ONLY") {
        await prisma.garment.update({
          where: { id: garment.id },
          data: { processingStatus: "NORMALIZING", processingError: null },
        });

        const normalized = await ai.normalizeGarmentImage({
          imageBuffer: originalBytes,
          mimeType: originalMime,
          categoryHint: garment.category !== "TOP" ? garment.category : null,
          userHint: job.hint,
          nameHint: garment.name,
        });

        const cutout = await this.bgRemover.remove(normalized.buffer);
        const filename = `${garment.id}-${Date.now()}.png`;
        const oldProcessedUrl = garment.processedImageUrl;
        processedUrl = await storage.save("processed", filename, cutout.buffer);
        latestProcessedBytes = cutout.buffer;

        // Immediately persist processedImageUrl BEFORE Step 2 so tagging failure never discards it
        await prisma.garment.update({
          where: { id: garment.id },
          data: {
            processedImageUrl: processedUrl,
            processingStatus: job.mode === "FULL" ? "TAGGING" : "READY",
            processingError: null,
          },
        });

        if (oldProcessedUrl && oldProcessedUrl !== processedUrl) {
          await storage.deleteByUrl(oldProcessedUrl).catch(() => {});
        }

        // Refresh linked outfit preview thumbnails when a garment image is re-normalized
        await refreshOutfitsForGarment(garment.id);
      }

      // STEP 2: Vision Tagging
      if (job.mode === "FULL" || job.mode === "TAG_ONLY") {
        await prisma.garment.update({
          where: { id: garment.id },
          data: { processingStatus: "TAGGING", processingError: null },
        });

        const bytesForTagging =
          latestProcessedBytes ??
          (processedUrl ? await storage.readByUrl(processedUrl) : null) ??
          originalBytes;
        const mimeForTagging =
          latestProcessedBytes || processedUrl ? "image/png" : originalMime;

        const tags = await ai.tagGarment({
          imageBuffer: bytesForTagging,
          mimeType: mimeForTagging,
          filenameHint: garment.name,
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
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[WardrobeQueue] Job failed for garment ${job.garmentId}:`, message);
      try {
        await prisma.garment.update({
          where: { id: job.garmentId },
          data: {
            processingStatus: "FAILED",
            processingError: message.slice(0, 500),
          },
        });
      } catch {
        // Garment may have been deleted while job ran
      }
    }
  }
}

export function getQueue(): WardrobeQueue {
  if (!globalThis.__wardrobeQueue) {
    globalThis.__wardrobeQueue = new WardrobeQueue();
  }
  return globalThis.__wardrobeQueue;
}
