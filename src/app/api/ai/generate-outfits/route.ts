import { NextResponse } from "next/server";
import { isMockAiMode } from "@/lib/ai";
import { getOutfitStylist } from "@/lib/ai/registry";
import { validateAndHydrateAiProposals } from "@/lib/ai/stylistValidator";
import { recordAiUsage } from "@/lib/ai/usage";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { AiStyleRequestSchema, parseJsonArray, serializeGarment } from "@/lib/domain/schemas";
import { checkRateLimit } from "@/lib/rateLimit";

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const rl = await checkRateLimit({
    namespace: "ai-generate-outfits",
    identifier: auth.user.id,
    limit: 20,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached for AI styling. Retry in ${rl.retryAfterSeconds}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = AiStyleRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const req = parsed.data;
  const allReady = await prisma.garment.findMany({
    where: { userId: auth.user.id, isArchived: false, processingStatus: "READY" },
  });

  if (allReady.length === 0) {
    return NextResponse.json(
      { error: "Add at least one garment before using AI Style." },
      { status: 400 }
    );
  }

  const allDto = allReady.map(serializeGarment);
  const dtoById = new Map(allDto.map((g) => [g.id, g]));
  const lockedIds = new Set(req.lockedItems.map((l) => l.garmentId));

  const filteredPool = allReady.filter((g) => {
    if (lockedIds.has(g.id)) return true;
    const gSeasons = parseJsonArray(g.seasons);
    const seasonOk = req.seasons.length === 0 || req.seasons.some((s) => gSeasons.includes(s));
    const formalityOk = !req.formality || g.formality === req.formality;
    return seasonOk && formalityOk;
  });

  const catalogForAi = (filteredPool.length >= 4 ? filteredPool : allReady).map(serializeGarment);
  const validLocked = req.lockedItems.filter((l) => dtoById.has(l.garmentId));

  try {
    const stylist = getOutfitStylist();
    const rawProposals = await stylist.propose({
      garments: catalogForAi,
      seasons: req.seasons,
      formality: req.formality,
      occasion: req.occasion,
      vibePrompt: req.vibePrompt,
      lockedItems: validLocked,
    });

    await recordAiUsage({
      userId: auth.user.id,
      kind: "OUTFIT_STYLE",
      model: process.env.AI_TEXT_MODEL?.trim() || "gemini-helium",
      units: 1,
      isMock: isMockAiMode(),
    });

    const proposals = validateAndHydrateAiProposals({
      rawResponse: { proposals: rawProposals },
      userGarments: allDto,
      lockedItems: validLocked,
      defaultOccasion: req.occasion,
      defaultSeasons: req.seasons,
    });

    return NextResponse.json({
      proposals,
      provider: stylist.name,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
