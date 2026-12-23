import { GeminiAiProvider } from "./gemini";
import { MockAiProvider } from "./mock";
import type { AiProvider } from "./types";

declare global {
  var __wardrobeAiProvider: AiProvider | undefined;
}

export function isMockAiMode(): boolean {
  return process.env.AI_MOCK_MODE === "true";
}

export function getAiProvider(): AiProvider {
  const wantMock = isMockAiMode();
  const existing = globalThis.__wardrobeAiProvider;
  if (existing && existing.name === (wantMock ? "mock" : "gemini")) {
    return existing;
  }
  const next = wantMock ? new MockAiProvider() : new GeminiAiProvider();
  globalThis.__wardrobeAiProvider = next;
  return next;
}

export type { AiProvider, AiOutfitProposalRaw } from "./types";
