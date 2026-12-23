import sharp from "sharp";
import {
  Background,
  GoogleGenAI,
  JobState,
  ThinkingLevel,
  type GenerateContentConfig,
  type GenerateContentResponse,
  type InlinedRequest,
} from "@google/genai";
import { getCanonicalHex, normalizeColorName } from "@/lib/domain/colors";
import {
  AiOutfitProposalsResponseSchema,
  AiTaggingResultSchema,
  type AiTaggingResult,
} from "@/lib/domain/schemas";
import { buildNormalizationPrompt, buildStylistPrompt, buildTaggingPrompt } from "./prompts";
import type {
  AiOutfitProposalRaw,
  AiProvider,
  BatchNormalizeItem,
  BatchNormalizeResult,
  GenerateOutfitsInput,
  NormalizeImageInput,
  TagGarmentInput,
} from "./types";

function getErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const e = err as { status?: number; statusCode?: number; code?: number };
  if (typeof e.status === "number") return e.status;
  if (typeof e.statusCode === "number") return e.statusCode;
  if (typeof e.code === "number") return e.code;
  return undefined;
}

function isModelNotFoundError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 404) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes("not found") || (msg.includes("model") && msg.includes("does not exist"));
}

function isZeroQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes("limit: 0") || msg.includes("limit:0");
}

function isInvalidArgumentError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 400) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes("invalid_argument") || msg.includes("not supported");
}

function isTransientError(err: unknown): boolean {
  // Hard zero-quota (limit: 0 on Free Tier) will never succeed on immediate retry
  if (isZeroQuotaError(err)) return false;
  const status = getErrorStatus(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("rate limit") ||
    msg.includes("resource_exhausted") ||
    msg.includes("temporarily unavailable") ||
    msg.includes("timeout") ||
    msg.includes("econnreset")
  );
}

async function withRetry<T>(
  label: string,
  fn: () => Promise<T>,
  opts: { attempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const attempts = opts.attempts ?? 3;
  const baseDelayMs = opts.baseDelayMs ?? 1200;

  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (i === attempts - 1 || !isTransientError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 400);
      const delay = baseDelayMs * Math.pow(2, i) + jitter;
      console.warn(
        `[GeminiAiProvider] ${label} transient failure (attempt ${i + 1}/${attempts}), retrying in ${delay}ms`
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (match ? match[1] : trimmed).trim();
}

function getConfiguredThinkingLevel(): ThinkingLevel {
  const raw = (process.env.AI_THINKING_LEVEL ?? "MINIMAL").trim().toUpperCase();
  switch (raw) {
    case "LOW":
      return ThinkingLevel.LOW;
    case "MEDIUM":
      return ThinkingLevel.MEDIUM;
    case "HIGH":
      return ThinkingLevel.HIGH;
    case "MINIMAL":
    default:
      return ThinkingLevel.MINIMAL;
  }
}

function getConfiguredImageSize(): string {
  return process.env.AI_IMAGE_SIZE?.trim() || "1K";
}

function isNativeTransparencyEnabled(): boolean {
  return process.env.AI_NATIVE_TRANSPARENCY !== "false";
}

/**
 * Downscale reference images before sending to Gemini to keep input token costs low
 * while preserving full fidelity for 1K studio flat-lay generation.
 */
async function shrinkForApiInput(
  buffer: Buffer,
  maxDim: number
): Promise<{ data: string; mimeType: string }> {
  try {
    const out = await sharp(buffer)
      .rotate()
      .resize(maxDim, maxDim, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86 })
      .toBuffer();
    return { data: out.toString("base64"), mimeType: "image/jpeg" };
  } catch {
    return { data: buffer.toString("base64"), mimeType: "image/jpeg" };
  }
}

function buildImageGenConfig(opts: {
  includeNativeAlpha: boolean;
  includeThinking: boolean;
}): GenerateContentConfig {
  const imageConfig: NonNullable<GenerateContentConfig["imageConfig"]> = {
    aspectRatio: "1:1",
    imageSize: getConfiguredImageSize(), // Default "1K" (1024x1024)
  };
  if (opts.includeNativeAlpha) {
    imageConfig.background = Background.TRANSPARENT;
  }

  const config: GenerateContentConfig = {
    responseModalities: ["TEXT", "IMAGE"],
    temperature: 0.15,
    imageConfig,
  };
  if (opts.includeThinking) {
    config.thinkingConfig = {
      thinkingLevel: getConfiguredThinkingLevel(), // Default ThinkingLevel.MINIMAL
    };
  }
  return config;
}

function extractInlineImage(
  response: GenerateContentResponse | undefined,
  model: string
): { buffer: Buffer; mimeType: string } {
  const candidates = response?.candidates ?? [];
  for (const candidate of candidates) {
    const parts = candidate.content?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data) {
        return {
          buffer: Buffer.from(part.inlineData.data, "base64"),
          mimeType: part.inlineData.mimeType ?? "image/png",
        };
      }
    }
  }
  throw new Error(`Model "${model}" returned no image payload during garment normalization.`);
}

const BATCH_TERMINAL_STATES = new Set<string>([
  JobState.JOB_STATE_SUCCEEDED,
  JobState.JOB_STATE_FAILED,
  JobState.JOB_STATE_CANCELLED,
  JobState.JOB_STATE_EXPIRED,
  JobState.JOB_STATE_PARTIALLY_SUCCEEDED,
]);

export class GeminiAiProvider implements AiProvider {
  readonly name = "gemini";
  private client: GoogleGenAI | null = null;

  private getClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        "GEMINI_API_KEY is missing. Add GEMINI_API_KEY to your .env or set AI_MOCK_MODE=\"true\" for local offline testing."
      );
    }
    if (!this.client) {
      this.client = new GoogleGenAI({ apiKey });
    }
    return this.client;
  }

  private async withModelFallback<T>(
    kind: "image" | "text",
    primary: string,
    fallback: string,
    run: (model: string) => Promise<T>
  ): Promise<T> {
    try {
      return await withRetry(`${kind}:${primary}`, () => run(primary));
    } catch (primaryErr) {
      const shouldFallback = isModelNotFoundError(primaryErr) || isZeroQuotaError(primaryErr);
      if (fallback && fallback !== primary && shouldFallback) {
        const reason = isZeroQuotaError(primaryErr)
          ? "has zero quota (limit: 0)"
          : "was not found (404)";
        console.warn(
          `[GeminiAiProvider] Primary ${kind} model "${primary}" ${reason}; retrying with fallback "${fallback}".`
        );
        try {
          return await withRetry(`${kind}:${fallback}`, () => run(fallback));
        } catch (fallbackErr) {
          throw new Error(
            `Both configured ${kind} models failed ("${primary}" and "${fallback}"). Verify AI_${kind.toUpperCase()}_MODEL in .env or billing/quota in AI Studio. Last error: ${
              fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
            }`
          );
        }
      }
      if (isModelNotFoundError(primaryErr)) {
        throw new Error(
          `Configured ${kind} model "${primary}" was not found (404). Update AI_${kind.toUpperCase()}_MODEL in .env. Error: ${
            primaryErr instanceof Error ? primaryErr.message : String(primaryErr)
          }`
        );
      }
      throw primaryErr;
    }
  }

  async normalizeGarmentImage(
    input: NormalizeImageInput
  ): Promise<{ buffer: Buffer; mimeType: string }> {
    const ai = this.getClient();
    const primary = process.env.AI_IMAGE_MODEL?.trim() || "gemini-nano-banana-3";
    const fallback = process.env.AI_IMAGE_FALLBACK_MODEL?.trim() || "gemini-nano-banana-2.1";
    const nativeAlpha = isNativeTransparencyEnabled();
    const shrunk = await shrinkForApiInput(input.imageBuffer, 1024);

    return this.withModelFallback("image", primary, fallback, async (model) => {
      const prompt = buildNormalizationPrompt(input.categoryHint, input.userHint, nativeAlpha);
      const contents = [
        {
          role: "user" as const,
          parts: [
            { inlineData: { mimeType: shrunk.mimeType, data: shrunk.data } },
            { text: prompt },
          ],
        },
      ];

      try {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: buildImageGenConfig({
            includeNativeAlpha: nativeAlpha,
            includeThinking: true,
          }),
        });
        return extractInlineImage(response, model);
      } catch (err) {
        // If a model rejects background:TRANSPARENT or thinkingConfig, log the exact reason
        // and strip only the rejected option while keeping 1K + minimal thinking whenever supported.
        if (isInvalidArgumentError(err)) {
          const reason = err instanceof Error ? err.message : String(err);
          const lower = reason.toLowerCase();
          console.warn(
            `[GeminiAiProvider] "${model}" rejected advanced config (${reason.slice(0, 220)}); retrying with compatible 1K config.`
          );
          const dropBackground = lower.includes("background") || !lower.includes("thinking");
          const dropThinking = lower.includes("thinking");
          const fallbackPrompt = buildNormalizationPrompt(
            input.categoryHint,
            input.userHint,
            !dropBackground && nativeAlpha
          );
          const response = await ai.models.generateContent({
            model,
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { mimeType: shrunk.mimeType, data: shrunk.data } },
                  { text: fallbackPrompt },
                ],
              },
            ],
            config: buildImageGenConfig({
              includeNativeAlpha: !dropBackground && nativeAlpha,
              includeThinking: !dropThinking,
            }),
          });
          return extractInlineImage(response, model);
        }
        throw err;
      }
    });
  }

  /**
   * Submit a Gemini Batch API job (50% cost reduction) and return its resource name
   * immediately so the worker can persist it in SQLite and safely resume polling across restarts.
   */
  async submitBatchNormalization(
    items: BatchNormalizeItem[]
  ): Promise<{ jobName: string; model: string }> {
    const ai = this.getClient();
    const model = process.env.AI_IMAGE_MODEL?.trim() || "gemini-nano-banana-3";
    const nativeAlpha = isNativeTransparencyEnabled();
    const config = buildImageGenConfig({
      includeNativeAlpha: nativeAlpha,
      includeThinking: true,
    });

    const inlinedRequests: InlinedRequest[] = [];
    for (const item of items) {
      const shrunk = await shrinkForApiInput(item.imageBuffer, 1024);
      const prompt = buildNormalizationPrompt(item.categoryHint, item.userHint, nativeAlpha);
      inlinedRequests.push({
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: shrunk.mimeType, data: shrunk.data } },
              { text: prompt },
            ],
          },
        ],
        config,
        metadata: { garmentId: item.id },
      });
    }

    const createdJob = await ai.batches.create({
      model,
      src: inlinedRequests,
      config: { displayName: `wardrobe-os-import-${Date.now()}` },
    });

    if (!createdJob.name) {
      throw new Error("Gemini Batch API returned a job without a resource name.");
    }

    console.log(
      `[GeminiAiProvider] Submitted Batch API job "${createdJob.name}" (${items.length} garment(s), 50% off, ${getConfiguredImageSize()}, thinking=${getConfiguredThinkingLevel()}).`
    );

    return { jobName: createdJob.name, model };
  }

  /**
   * Poll a previously submitted Gemini Batch API job once.
   */
  async pollBatchNormalization(
    jobName: string,
    items: Array<{ id: string }>,
    model: string
  ): Promise<{
    done: boolean;
    status: string;
    error?: string;
    results?: BatchNormalizeResult[];
  }> {
    const ai = this.getClient();
    const job = await ai.batches.get({ name: jobName });
    const state = job.state ?? JobState.JOB_STATE_UNSPECIFIED;

    if (!BATCH_TERMINAL_STATES.has(state)) {
      return { done: false, status: state };
    }

    if (
      state === JobState.JOB_STATE_FAILED ||
      state === JobState.JOB_STATE_CANCELLED ||
      state === JobState.JOB_STATE_EXPIRED
    ) {
      return {
        done: true,
        status: state,
        error: job.error?.message ?? `Batch job ended with state ${state}`,
      };
    }

    const responses = job.dest?.inlinedResponses ?? [];
    const results = items.map((item, idx): BatchNormalizeResult => {
      const resp = responses[idx];
      if (!resp) {
        return { id: item.id, ok: false, error: "Missing response in batch output." };
      }
      if (resp.error) {
        return {
          id: item.id,
          ok: false,
          error: resp.error.message ?? `Batch item error (code ${resp.error.code ?? "unknown"})`,
        };
      }
      try {
        const extracted = extractInlineImage(resp.response, model);
        return { id: item.id, ok: true, ...extracted };
      } catch (err) {
        return {
          id: item.id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    });

    return { done: true, status: "SUCCEEDED", results };
  }

  async tagGarment(input: TagGarmentInput): Promise<AiTaggingResult> {
    const ai = this.getClient();
    const primary = process.env.AI_TEXT_MODEL?.trim() || "gemini-helium";
    const fallback = process.env.AI_TEXT_FALLBACK_MODEL?.trim() || "gemini-3.5-flash-lite";
    const prompt = buildTaggingPrompt();
    const shrunk = await shrinkForApiInput(input.imageBuffer, 768);

    return this.withModelFallback("text", primary, fallback, async (model) => {
      const contents = [
        {
          role: "user" as const,
          parts: [
            { inlineData: { mimeType: shrunk.mimeType, data: shrunk.data } },
            { text: prompt },
          ],
        },
      ];

      let response: GenerateContentResponse;
      try {
        response = await ai.models.generateContent({
          model,
          contents,
          config: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel: getConfiguredThinkingLevel() },
          },
        });
      } catch (err) {
        if (isInvalidArgumentError(err)) {
          response = await ai.models.generateContent({
            model,
            contents,
            config: { responseMimeType: "application/json" },
          });
        } else {
          throw err;
        }
      }

      const text = response.text ?? "";
      const parsedJson: unknown = JSON.parse(stripJsonFences(text));
      const parsed = AiTaggingResultSchema.safeParse(parsedJson);
      if (!parsed.success) {
        throw new Error(
          `AI tagging response failed validation: ${parsed.error.issues.map((i) => i.message).join("; ")}`
        );
      }

      const normalizedColor = normalizeColorName(parsed.data.primaryColor);
      return {
        ...parsed.data,
        primaryColor: normalizedColor,
        colorHex: parsed.data.colorHex ?? getCanonicalHex(normalizedColor),
      };
    });
  }

  async generateOutfits(input: GenerateOutfitsInput): Promise<AiOutfitProposalRaw[]> {
    const ai = this.getClient();
    const primary = process.env.AI_TEXT_MODEL?.trim() || "gemini-helium";
    const fallback = process.env.AI_TEXT_FALLBACK_MODEL?.trim() || "gemini-3.5-flash-lite";
    const prompt = buildStylistPrompt(input);

    return this.withModelFallback("text", primary, fallback, async (model) => {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        },
      });

      const text = response.text ?? "";
      const parsedJson: unknown = JSON.parse(stripJsonFences(text));
      const parsed = AiOutfitProposalsResponseSchema.safeParse(parsedJson);
      if (!parsed.success) {
        throw new Error(
          `AI stylist response failed validation: ${parsed.error.issues.map((i) => i.message).join("; ")}`
        );
      }
      return parsed.data.proposals.map((p, idx) => ({
        name: p.title ?? p.name ?? `Editorial Look 0${idx + 1}`,
        occasion: p.occasion,
        seasons: p.seasons,
        rationale: p.aiRationale ?? p.rationale ?? "Balanced proportion and color harmony.",
        items: p.items,
      }));
    });
  }
}
