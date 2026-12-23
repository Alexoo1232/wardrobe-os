"use client";

import { buildStudioRemakePrompt } from "@/lib/ai/studioPrompts";
import { autoCropAndCenterPng, prepareBrowserImage } from "./canvasProcessor";
import { getClientCutoutEngine } from "./rembgWebgpuEngine";

interface PuterTxt2ImgOptions {
  model?: string;
  input_image?: string;
  input_image_mime_type?: string;
  ratio?: { w: number; h: number };
  quality?: string;
}

interface PuterAiApi {
  txt2img(prompt: string, options?: PuterTxt2ImgOptions): Promise<HTMLImageElement>;
}

interface PuterClient {
  ai: PuterAiApi;
}

async function loadPuterClient(): Promise<PuterClient> {
  if (typeof window === "undefined") {
    throw new Error("Puter.js must only run in the browser.");
  }
  const mod = await import("@heyputer/puter.js");
  const candidate = (mod.default ?? (mod as unknown as { puter?: PuterClient }).puter ?? mod) as unknown as PuterClient;
  if (!candidate?.ai?.txt2img) {
    throw new Error("Could not initialize Puter.js AI client.");
  }
  return candidate;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not encode image to base64."));
    reader.readAsDataURL(blob);
  });
}

async function waitForImageDecode(img: HTMLImageElement): Promise<HTMLImageElement> {
  if (img.complete && img.naturalWidth > 0) return img;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Failed to decode image returned by Puter.js."));
  });
  return img;
}

/**
 * Mode A: Zero-budget Puter.js client-side AI Studio Steam & Remake.
 * Lazy-loads `@heyputer/puter.js` strictly on user click (never during SSR),
 * falls back from `google/gemini-nano-banana-3` -> `gemini-nano-banana-3`,
 * runs local `rembg-webgpu` if the returned image is opaque, and centers to 1024x1024 RGBA PNG.
 */
export async function runPuterStudioRemake(params: {
  originalImageUrl: string;
  category?: string | null;
  hint?: string | null;
  preferredModel?: string;
  onStatus?: (msg: string) => void;
}): Promise<Blob> {
  params.onStatus?.("PREPARING REFERENCE PHOTO...");
  const origRes = await fetch(params.originalImageUrl, { cache: "no-store" });
  if (!origRes.ok) {
    throw new Error("Could not load original garment photo for Puter remake.");
  }
  const origBlob = await origRes.blob();
  const origFile = new File([origBlob], "garment.jpg", { type: origBlob.type || "image/jpeg" });
  const prepared = await prepareBrowserImage(origFile, 1024);
  const base64Data = await blobToBase64(prepared.blob);

  const primaryModel =
    params.preferredModel?.trim() ||
    process.env.NEXT_PUBLIC_PUTER_IMAGE_MODEL?.trim() ||
    "google/gemini-nano-banana-3";
  const fallbackModel = "gemini-nano-banana-3";
  const prompt = buildStudioRemakePrompt(params.category, params.hint, true);

  params.onStatus?.("CONNECTING TO PUTER.JS (SIGN IN IF PROMPTED)...");
  const puter = await loadPuterClient();

  let imgEl: HTMLImageElement;
  try {
    imgEl = await puter.ai.txt2img(prompt, {
      model: primaryModel,
      input_image: base64Data,
      input_image_mime_type: "image/jpeg",
      ratio: { w: 1, h: 1 },
      quality: "1K",
    });
  } catch (primaryErr) {
    const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    if (/cancel|closed|abort|dismiss/i.test(msg)) {
      throw new Error("Puter sign-in or generation was cancelled.");
    }
    if (primaryModel !== fallbackModel) {
      params.onStatus?.(`RETRYING WITH ${fallbackModel.toUpperCase()}...`);
      try {
        imgEl = await puter.ai.txt2img(prompt, {
          model: fallbackModel,
          input_image: base64Data,
          input_image_mime_type: "image/jpeg",
          ratio: { w: 1, h: 1 },
          quality: "1K",
        });
      } catch (fallbackErr) {
        const fMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        if (/cancel|closed|abort|dismiss/i.test(fMsg)) {
          throw new Error("Puter sign-in or generation was cancelled.");
        }
        throw new Error(`Puter AI Studio Remake failed: ${fMsg}`);
      }
    } else {
      throw new Error(`Puter AI Studio Remake failed: ${msg}`);
    }
  }

  await waitForImageDecode(imgEl);
  params.onStatus?.("VERIFYING ALPHA & CENTERING 1024×1024...");
  const inspected = await autoCropAndCenterPng(imgEl, {
    canvasSize: 1024,
    marginRatio: 0.1,
  });

  if (inspected.hasNativeAlpha) {
    return inspected.blob;
  }

  // Opaque output from Puter: strip background locally with rembg-webgpu
  params.onStatus?.("CUTTING OUT OPAQUE STUDIO BACKDROP LOCALLY...");
  return getClientCutoutEngine().cutoutOpaqueImage(imgEl);
}
