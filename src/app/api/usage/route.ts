import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guard";
import { ensureSqlitePragmas } from "@/lib/db";
import { getUsageSummary } from "@/lib/ai/usage";

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const summary = await getUsageSummary(auth.user.id);
  return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
}
