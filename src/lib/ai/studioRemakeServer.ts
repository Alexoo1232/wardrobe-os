import sharp from "sharp";
import { StudioBackgroundRemover } from "./background-removal";
import { GeminiAiProvider } from "./gemini";
import { buildStudioRemakePrompt } from "./studioPrompts";

export interface StudioRemakeInput {
  imageBuffer: Buffer;
  mimeType: string;
  category?: string | null;
  hint?: string | null;
  name?: string | null;
}

export interface StudioRemakeResult {
  buffer: Buffer;
  mimeType: "image/png";
  provider: string;
}

export interface IStudioRemakeProvider {
  readonly name: string;
  remake(input: StudioRemakeInput): Promise<StudioRemakeResult>;
}

const bgRemover = new StudioBackgroundRemover();

export class NanoBanana3Provider implements IStudioRemakeProvider {
  readonly name = "nano-banana-3";
  private readonly gemini = new GeminiAiProvider();

  async remake(input: StudioRemakeInput): Promise<StudioRemakeResult> {
    const raw = await this.gemini.normalizeGarmentImage({
      imageBuffer: input.imageBuffer,
      mimeType: input.mimeType,
      categoryHint: input.category,
      userHint: input.hint,
      nameHint: input.name,
    });
    const cutout = await bgRemover.remove(raw.buffer);
    return { buffer: cutout.buffer, mimeType: "image/png", provider: this.name };
  }
}

export class Flux2KleinProvider implements IStudioRemakeProvider {
  readonly name = "flux-2-klein";

  async remake(input: StudioRemakeInput): Promise<StudioRemakeResult> {
    const apiUrl = process.env.FLUX_API_URL?.trim();
    const apiKey = process.env.FLUX_API_KEY?.trim();
    if (!apiUrl || !apiKey) {
      throw new Error(
        "Flux2KleinProvider requires FLUX_API_URL and FLUX_API_KEY (or switch STUDIO_SERVER_PROVIDER=nano-banana-3)."
      );
    }

    const prompt = buildStudioRemakePrompt(input.category, input.hint, false);
    const prepared = await sharp(input.imageBuffer)
      .rotate()
      .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer();

    const res = await fetch(apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Key ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt,
        image_url: `data:image/jpeg;base64,${prepared.toString("base64")}`,
        image_size: { width: 1024, height: 1024 },
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`FLUX.2 [klein] 4B request failed (${res.status}): ${txt.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      images?: Array<{ url?: string; content?: string }>;
      image?: { url?: string };
    };
    const imgUrl = data.images?.[0]?.url ?? data.image?.url;
    if (!imgUrl) {
      throw new Error("FLUX.2 [klein] 4B returned no image URL.");
    }

    const imgRes = await fetch(imgUrl);
    if (!imgRes.ok) {
      throw new Error(`Could not download FLUX output image (${imgRes.status}).`);
    }
    const rawBuf = Buffer.from(await imgRes.arrayBuffer());
    const cutout = await bgRemover.remove(rawBuf);
    return { buffer: cutout.buffer, mimeType: "image/png", provider: this.name };
  }
}

export class MockStudioProvider implements IStudioRemakeProvider {
  readonly name = "mock-studio";

  async remake(input: StudioRemakeInput): Promise<StudioRemakeResult> {
    await new Promise((r) => setTimeout(r, 180));
    const polished = await sharp(input.imageBuffer)
      .rotate()
      .ensureAlpha()
      .modulate({ brightness: 1.03, saturation: 1.04 })
      .png()
      .toBuffer();
    const cutout = await bgRemover.remove(polished);
    return { buffer: cutout.buffer, mimeType: "image/png", provider: this.name };
  }
}
