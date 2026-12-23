"use client";

import { autoCropAndCenterPng, isHeicLike, prepareBrowserImage } from "./canvasProcessor";
import type { ClientCutoutResult, CutoutProgress, IClientCutoutEngine } from "./types";

type RembgModule = typeof import("rembg-webgpu");

let cachedRembgPromise: Promise<RembgModule> | null = null;

function loadRembg(): Promise<RembgModule> {
  if (typeof window === "undefined") {
    throw new Error("rembg-webgpu must only be loaded in the browser.");
  }
  if (!cachedRembgPromise) {
    cachedRembgPromise = import("rembg-webgpu");
  }
  return cachedRembgPromise;
}

export class RembgWebgpuEngine implements IClientCutoutEngine {
  readonly name = "rembg-webgpu";

  async getHardwareLabel(): Promise<string> {
    if (typeof window === "undefined") return "ENGINE: CLIENT";
    try {
      const rembg = await loadRembg();
      const cap = await rembg.getCapabilities();
      if (cap.device === "webgpu" && cap.dtype === "fp16") return "ENGINE: WEBGPU FP16";
      if (cap.device === "webgpu") return "ENGINE: WEBGPU FP32";
      return "ENGINE: WASM FALLBACK";
    } catch {
      return "ENGINE: WASM FALLBACK";
    }
  }

  async subscribe(listener: (state: CutoutProgress) => void): Promise<() => void> {
    if (typeof window === "undefined") return () => {};
    try {
      const rembg = await loadRembg();
      return rembg.subscribeToProgress((state) => {
        listener({
          phase: state.phase,
          progress: Math.round(state.progress ?? 0),
          errorMsg: state.errorMsg,
        });
      });
    } catch {
      return () => {};
    }
  }

  async cutoutOpaqueImage(source: Blob | HTMLImageElement): Promise<Blob> {
    const rembg = await loadRembg();
    let inputBlob: Blob;
    if (source instanceof Blob) {
      inputBlob = source;
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = source.naturalWidth || source.width;
      canvas.height = source.naturalHeight || source.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable.");
      ctx.drawImage(source, 0, 0);
      inputBlob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Blob conversion failed"))), "image/png")
      );
    }

    const inputUrl = URL.createObjectURL(inputBlob);
    let resultBlobUrl: string | null = null;
    let resultPreviewUrl: string | null = null;

    try {
      const res = await rembg.removeBackground(inputUrl);
      resultBlobUrl = res.blobUrl;
      resultPreviewUrl = res.previewUrl;
      const fetched = await fetch(res.blobUrl);
      const rawCutout = await fetched.blob();
      const framed = await autoCropAndCenterPng(rawCutout, {
        canvasSize: 1024,
        marginRatio: 0.1,
      });
      return framed.blob;
    } finally {
      URL.revokeObjectURL(inputUrl);
      if (resultBlobUrl) URL.revokeObjectURL(resultBlobUrl);
      if (resultPreviewUrl) URL.revokeObjectURL(resultPreviewUrl);
    }
  }

  async processFile(
    file: File,
    opts: { normalizeTone?: boolean } = {}
  ): Promise<ClientCutoutResult> {
    const started = performance.now();
    const prepared = await prepareBrowserImage(file, 1600);

    // Undecodable HEIC/HEIF in browser: upload raw gracefully without crashing
    if (prepared.rawFallback) {
      return {
        originalBlob: file,
        cutoutBlob: null,
        dominantColor: "BLACK",
        assetTier: "RAW",
        rawHeic: isHeicLike(file),
        processingSeconds: Number(((performance.now() - started) / 1000).toFixed(2)),
      };
    }

    const inputUrl = URL.createObjectURL(prepared.blob);
    let resultBlobUrl: string | null = null;
    let resultPreviewUrl: string | null = null;

    try {
      const rembg = await loadRembg();
      const res = await rembg.removeBackground(inputUrl);
      resultBlobUrl = res.blobUrl;
      resultPreviewUrl = res.previewUrl;

      const cutoutResp = await fetch(res.blobUrl);
      const cutoutRawBlob = await cutoutResp.blob();
      const framed = await autoCropAndCenterPng(cutoutRawBlob, {
        canvasSize: 1024,
        marginRatio: 0.1,
        normalizeTone: Boolean(opts.normalizeTone),
      });

      return {
        originalBlob: prepared.blob,
        cutoutBlob: framed.blob,
        dominantColor: framed.dominantColor,
        assetTier: "FREE_CUTOUT",
        rawHeic: false,
        processingSeconds: Number(((performance.now() - started) / 1000).toFixed(2)),
      };
    } catch (err) {
      console.warn(
        "[RembgWebgpuEngine] Cutout failed; falling back to raw upload:",
        err instanceof Error ? err.message : String(err)
      );
      return {
        originalBlob: prepared.blob,
        cutoutBlob: null,
        dominantColor: "BLACK",
        assetTier: "RAW",
        rawHeic: false,
        processingSeconds: Number(((performance.now() - started) / 1000).toFixed(2)),
      };
    } finally {
      URL.revokeObjectURL(inputUrl);
      if (resultBlobUrl) URL.revokeObjectURL(resultBlobUrl);
      if (resultPreviewUrl) URL.revokeObjectURL(resultPreviewUrl);
    }
  }
}

let singletonEngine: RembgWebgpuEngine | null = null;

export function getClientCutoutEngine(): IClientCutoutEngine {
  if (!singletonEngine) {
    singletonEngine = new RembgWebgpuEngine();
  }
  return singletonEngine;
}
