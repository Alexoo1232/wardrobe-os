import type { AiTaggingResult, GarmentDTO } from "@/lib/domain/schemas";

export interface NormalizeImageInput {
  imageBuffer: Buffer;
  mimeType: string;
  categoryHint?: string | null;
  userHint?: string | null;
  nameHint?: string | null;
}

export interface TagGarmentInput {
  imageBuffer: Buffer;
  mimeType: string;
  filenameHint?: string | null;
}

export interface GenerateOutfitsInput {
  garments: GarmentDTO[];
  seasons: string[];
  formality?: string | null;
  occasion?: string | null;
  vibePrompt?: string | null;
  lockedItems: Array<{ slot: string; garmentId: string }>;
}

export interface AiOutfitProposalRaw {
  name: string;
  occasion?: string;
  seasons: string[];
  rationale: string;
  items: Array<{ garmentId: string; slot: string }>;
}

export interface BatchNormalizeItem extends NormalizeImageInput {
  id: string;
}

export type BatchNormalizeResult =
  | { id: string; ok: true; buffer: Buffer; mimeType: string }
  | { id: string; ok: false; error: string };

export interface BatchPollOutcome {
  done: boolean;
  status: string;
  error?: string;
  results?: BatchNormalizeResult[];
}

export interface AiProvider {
  readonly name: string;
  normalizeGarmentImage(input: NormalizeImageInput): Promise<{ buffer: Buffer; mimeType: string }>;
  /** Optional 50%-off Gemini Batch API: submit & persist jobName separately from polling */
  submitBatchNormalization?(items: BatchNormalizeItem[]): Promise<{ jobName: string; model: string }>;
  pollBatchNormalization?(
    jobName: string,
    items: Array<{ id: string }>,
    model: string
  ): Promise<BatchPollOutcome>;
  tagGarment(input: TagGarmentInput): Promise<AiTaggingResult>;
  generateOutfits(input: GenerateOutfitsInput): Promise<AiOutfitProposalRaw[]>;
}
