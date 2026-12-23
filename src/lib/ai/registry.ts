import { getStudioServerProvider } from "@/lib/auth/types";
import type { AiTaggingResult } from "@/lib/domain/schemas";
import { getAiProvider, isMockAiMode } from "./index";
import {
  Flux2KleinProvider,
  MockStudioProvider,
  NanoBanana3Provider,
  type IStudioRemakeProvider,
} from "./studioRemakeServer";
import type { AiOutfitProposalRaw, GenerateOutfitsInput, TagGarmentInput } from "./types";

export interface IGarmentTagger {
  readonly name: string;
  tag(input: TagGarmentInput): Promise<AiTaggingResult>;
}

export interface IOutfitStylist {
  readonly name: string;
  propose(input: GenerateOutfitsInput): Promise<AiOutfitProposalRaw[]>;
}

export function getStudioRemakeProvider(): IStudioRemakeProvider {
  if (isMockAiMode()) return new MockStudioProvider();
  const configured = getStudioServerProvider();
  if (configured === "flux-2-klein") return new Flux2KleinProvider();
  return new NanoBanana3Provider();
}

export function getGarmentTagger(): IGarmentTagger {
  const provider = getAiProvider();
  return {
    name: provider.name,
    tag: (input) => provider.tagGarment(input),
  };
}

export function getOutfitStylist(): IOutfitStylist {
  const provider = getAiProvider();
  return {
    name: provider.name,
    propose: (input) => provider.generateOutfits(input),
  };
}
