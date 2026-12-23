import { NextResponse } from "next/server";
import { grantPurchasedCredits } from "@/lib/billing/credits";
import { getPaymentProvider } from "@/lib/billing/payments";
import { ensureSqlitePragmas, prisma } from "@/lib/db";

/**
 * Idempotent payment webhook endpoint (Polar.sh / Paddle / Stripe).
 * Uses `CreditTransaction.externalPaymentId @unique` inside `prisma.$transaction`
 * so retried webhook deliveries never double-credit a user.
 */
export async function POST(request: Request): Promise<NextResponse> {
  await ensureSqlitePragmas();

  const rawBody = await request.text();
  if (!rawBody.trim()) {
    return NextResponse.json({ error: "Empty webhook body." }, { status: 400 });
  }

  let parsed;
  try {
    parsed = await getPaymentProvider().verifyAndParseWebhook(request, rawBody);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Webhook verification failed." },
      { status: 401 }
    );
  }

  const user = await prisma.user.findUnique({ where: { id: parsed.userId }, select: { id: true } });
  if (!user) {
    return NextResponse.json({ error: "Target user not found." }, { status: 404 });
  }

  const outcome = await grantPurchasedCredits({
    userId: parsed.userId,
    amount: parsed.credits,
    provider: parsed.provider,
    externalPaymentId: parsed.externalPaymentId,
    upgradeToPro: parsed.upgradeToPro,
  });

  return NextResponse.json({
    ok: true,
    applied: outcome.applied,
    duplicate: !outcome.applied,
    newBalance: outcome.newBalance,
  });
}
