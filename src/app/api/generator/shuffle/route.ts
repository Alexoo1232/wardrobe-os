import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { serializeGarment, ShuffleRequestSchema } from "@/lib/domain/schemas";
import { generateShuffledOutfit } from "@/lib/outfit/shuffle";

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = ShuffleRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const allReady = await prisma.garment.findMany({
    where: { userId: auth.user.id, isArchived: false, processingStatus: "READY" },
  });

  const result = generateShuffledOutfit(allReady.map(serializeGarment), {
    seasons: parsed.data.seasons,
    formality: parsed.data.formality,
    lockedItems: parsed.data.lockedItems,
    includeOuterwear: parsed.data.includeOuterwear,
    includeHeadwear: parsed.data.includeHeadwear,
    includeAccessory: parsed.data.includeAccessory,
    preferOnePiece: parsed.data.preferOnePiece,
  });

  return NextResponse.json(result);
}
