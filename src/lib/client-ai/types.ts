import type { CanonicalColorName } from "@/lib/domain/colors";

export type CutoutPhase = "idle" | "downloading" | "building" | "ready" | "error";

export interface CutoutProgress {
  phase: CutoutPhase;
  progress: number;
  errorMsg?: string;
}

export interface ClientCutoutResult {
  originalBlob: Blob;
  cutoutBlob: Blob | null;
  dominantColor: CanonicalColorName;
  assetTier: "FREE_CUTOUT" | "RAW";
  rawHeic: boolean;
  processingSeconds: number;
}

export interface IClientCutoutEngine {
  readonly name: string;
  getHardwareLabel(): Promise<string>;
  subscribe(listener: (state: CutoutProgress) => void): Promise<() => void>;
  processFile(file: File, opts?: { normalizeTone?: boolean }): Promise<ClientCutoutResult>;
  cutoutOpaqueImage(source: Blob | HTMLImageElement): Promise<Blob>;
}
