import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/guard";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { ReprocessSchema, serializeGarment } from "@/lib/domain/schemas";
import { getQueue } from "@/lib/queue/worker";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const authError = await requireApiAuth(request);
  if (authError) return authError;
  await ensureSqlitePragmas();

  const { id } = await context.params;
  const existing = await prisma.garment.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Garment not found." }, { status: 404 });
  }

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = ReprocessSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const { mode, hint } = parsed.data;
  const updated = await prisma.garment.update({
    where: { id },
    data: {
      processingStatus: mode === "TAG_ONLY" ? "TAGGING" : "QUEUED",
      processingError: null,
    },
  });

  getQueue().enqueue(id, mode, hint);

  return NextResponse.json({ garment: serializeGarment(updated) });
}
