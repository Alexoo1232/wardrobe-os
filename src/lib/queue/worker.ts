import { prisma } from "@/lib/db";
import { getAiProvider, isMockAiMode } from "@/lib/ai";
import { StudioBackgroundRemover } from "@/lib/ai/background-removal";
import { recordAiUsage } from "@/lib/ai/usage";
import type { BatchNormalizeItem, BatchNormalizeResult } from "@/lib/ai/types";
import { ACTIVE_PROCESSING_STATUSES } from "@/lib/domain/constants";
import { parseJsonArray, serializeJsonArray } from "@/lib/domain/schemas";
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

const BATCH_POLL_INTERVAL_MS = 10_000;
const BATCH_MAX_POLL_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours ceiling

class WardrobeQueue {
  private readonly maxConcurrency = 2;
  private activeCount = 0;
  private readonly pending: QueueJob[] = [];
  private readonly activeIds = new Set<string>();
  private readonly activeBatchPolls = new Set<string>();
  private readonly bgRemover = new StudioBackgroundRemover();

  enqueue(garmentId: string, mode: JobMode = "FULL", hint?: string): void {
    const existingIdx = this.pending.findIndex((j) => j.garmentId === garmentId);
    if (existingIdx !== -1) {
      this.pending[existingIdx] = { garmentId, mode, hint };
    } else {
      this.pending.push({ garmentId, mode, hint });
    }
    this.drain();
  }

  /**
   * Bulk import path using Gemini Batch API (50% off).
   * Persists the BatchJob resource name to SQLite immediately on submit so a server
   * restart resumes polling `ai.batches.get()` instead of re-submitting duplicate Standard calls.
   */
  enqueueBatch(garmentIds: string[]): void {
    const ai = getAiProvider();
    if (!ai.submitBatchNormalization || !ai.pollBatchNormalization || garmentIds.length < 2) {
      for (const id of garmentIds) this.enqueue(id, "FULL");
      return;
    }
    void this.submitAndTrackBatch(garmentIds);
  }

  private async submitAndTrackBatch(garmentIds: string[]): Promise<void> {
    const storage = getStorageService();
    const ai = getAiProvider();
    if (!ai.submitBatchNormalization || !ai.pollBatchNormalization) {
      for (const id of garmentIds) this.enqueue(id, "FULL");
      return;
    }

    const batchItems: BatchNormalizeItem[] = [];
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

    let persistedJobId: string;
    try {
      const { jobName, model } = await ai.submitBatchNormalization(batchItems);
      const record = await prisma.batchJob.create({
        data: {
          providerJobName: jobName,
          model,
          status: "RUNNING",
          garmentIdsJson: JSON.stringify(batchItems.map((b) => b.id)),
          itemCount: batchItems.length,
        },
      });
      persistedJobId = record.id;

      await recordAiUsage({
        kind: "IMAGE_BATCH",
        model,
        units: batchItems.length,
        isMock: isMockAiMode(),
        batchJobId: record.id,
      });
    } catch (submitErr) {
      // Only fall back to Standard API when initial submission itself failed (nothing charged yet)
      console.warn(
        "[WardrobeQueue] Batch API submission failed; falling back to Standard per-item queue:",
        submitErr instanceof Error ? submitErr.message : String(submitErr)
      );
      for (const b of batchItems) {
        this.enqueue(b.id, "FULL");
      }
      return;
    }

    void this.pollBatchJobLoop(persistedJobId);
  }

  private async pollBatchJobLoop(batchJobId: string): Promise<void> {
    if (this.activeBatchPolls.has(batchJobId)) return;
    this.activeBatchPolls.add(batchJobId);

    try {
      const ai = getAiProvider();
      if (!ai.pollBatchNormalization) return;

      while (true) {
        const job = await prisma.batchJob.findUnique({ where: { id: batchJobId } });
        if (!job || job.status !== "RUNNING") return;

        const garmentIds = parseJsonArray(job.garmentIdsJson);
        const ageMs = Date.now() - job.createdAt.getTime();
        if (ageMs > BATCH_MAX_POLL_AGE_MS) {
          const msg = "Batch job polling exceeded 24 hours.";
          await prisma.batchJob.update({
            where: { id: batchJobId },
            data: { status: "EXPIRED", error: msg, completedAt: new Date() },
          });
          await prisma.garment.updateMany({
            where: { id: { in: garmentIds }, processingStatus: "NORMALIZING" },
            data: { processingStatus: "FAILED", processingError: msg },
          });
          return;
        }

        let outcome;
        try {
          outcome = await ai.pollBatchNormalization(
            job.providerJobName,
            garmentIds.map((id) => ({ id })),
            job.model
          );
        } catch (pollErr) {
          // Transient poll error: keep BatchJob RUNNING and retry later (NEVER re-submit Standard!)
          console.warn(
            `[WardrobeQueue] Transient error polling BatchJob ${job.providerJobName}:`,
            pollErr instanceof Error ? pollErr.message : String(pollErr)
          );
          await new Promise((r) => setTimeout(r, BATCH_POLL_INTERVAL_MS));
          continue;
        }

        if (!outcome.done) {
          await new Promise((r) => setTimeout(r, BATCH_POLL_INTERVAL_MS));
          continue;
        }

        if (outcome.error || !outcome.results) {
          const status =
            outcome.status === "JOB_STATE_CANCELLED"
              ? "CANCELLED"
              : outcome.status === "JOB_STATE_EXPIRED"
              ? "EXPIRED"
              : "FAILED";
          const errMsg = outcome.error ?? `Batch job ended with state ${outcome.status}`;
          await prisma.batchJob.update({
            where: { id: batchJobId },
            data: { status, error: errMsg.slice(0, 500), completedAt: new Date() },
          });
          await prisma.garment.updateMany({
            where: { id: { in: garmentIds }, processingStatus: "NORMALIZING" },
            data: { processingStatus: "FAILED", processingError: errMsg.slice(0, 500) },
          });
          return;
        }

        await this.applyBatchResults(outcome.results);
        await prisma.batchJob.update({
          where: { id: batchJobId },
          data: { status: "SUCCEEDED", error: null, completedAt: new Date() },
        });
        console.log(`[WardrobeQueue] BatchJob "${job.providerJobName}" completed (${outcome.results.length} items).`);
        return;
      }
    } finally {
      this.activeBatchPolls.delete(batchJobId);
    }
  }

  private async applyBatchResults(results: BatchNormalizeResult[]): Promise<void> {
    const storage = getStorageService();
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
        const garment = await prisma.garment.findUnique({
          where: { id: res.id },
          select: { id: true, processedImageUrl: true },
        });
        if (!garment) continue;

        const cutout = await this.bgRemover.remove(res.buffer);
        const filename = `${res.id}-${Date.now()}.png`;
        const oldUrl = garment.processedImageUrl;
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
  }

  getStats(): { active: number; queued: number; activeBatches: number } {
    return {
      active: this.activeCount,
      queued: this.pending.length,
      activeBatches: this.activeBatchPolls.size,
    };
  }

  async recoverInterruptedJobs(): Promise<number> {
    let recovered = 0;
    try {
      // 1. Resume persisted Gemini Batch API jobs FIRST so their garments are NOT re-submitted!
      const runningBatches = await prisma.batchJob.findMany({
        where: { status: "RUNNING" },
      });
      const batchOwnedGarmentIds = new Set<string>();
      for (const batch of runningBatches) {
        for (const gid of parseJsonArray(batch.garmentIdsJson)) {
          batchOwnedGarmentIds.add(gid);
        }
        void this.pollBatchJobLoop(batch.id);
        recovered++;
      }
      if (runningBatches.length > 0) {
        console.log(
          `[WardrobeQueue] Resumed polling ${runningBatches.length} persisted Batch API job(s) (${batchOwnedGarmentIds.size} garment(s)).`
        );
      }

      // 2. Recover individual non-batch garments
      const stuck = await prisma.garment.findMany({
        where: { processingStatus: { in: [...ACTIVE_PROCESSING_STATUSES] } },
        select: { id: true, processingStatus: true, processedImageUrl: true },
      });
      for (const row of stuck) {
        if (batchOwnedGarmentIds.has(row.id)) continue;
        const mode: JobMode =
          row.processingStatus === "TAGGING" && row.processedImageUrl ? "TAG_ONLY" : "FULL";
        this.enqueue(row.id, mode);
        recovered++;
      }
      if (stuck.length > batchOwnedGarmentIds.size) {
        console.log(
          `[WardrobeQueue] Recovered ${stuck.length - batchOwnedGarmentIds.size} individual garment job(s).`
        );
      }
      return recovered;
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

        await recordAiUsage({
          kind: "IMAGE_STANDARD",
          model: process.env.AI_IMAGE_MODEL?.trim() || "gemini-nano-banana-3",
          units: 1,
          isMock: isMockAiMode(),
          garmentId: garment.id,
        });

        const cutout = await this.bgRemover.remove(normalized.buffer);
        const filename = `${garment.id}-${Date.now()}.png`;
        const oldProcessedUrl = garment.processedImageUrl;
        processedUrl = await storage.save("processed", filename, cutout.buffer);
        latestProcessedBytes = cutout.buffer;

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

        await recordAiUsage({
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
