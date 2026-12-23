import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/guard";
import { ensureSqlitePragmas } from "@/lib/db";
import { getUsageSummary } from "@/lib/ai/usage";

export async function GET(request: Request): Promise<NextResponse> {
  const authError = await requireApiAuth(request);
  if (authError) return authError;
  await ensureSqlitePragmas();

  const summary = await getUsageSummary();
  return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
}
