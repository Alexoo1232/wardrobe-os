import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guard";
import { getPaymentProviderName, isBillingMockMode } from "@/lib/auth/types";
import { grantPurchasedCredits } from "@/lib/billing/credits";
import { getCreditPackById } from "@/lib/billing/packs";
import { getPaymentProvider } from "@/lib/billing/payments";
import { ensureSqlitePragmas } from "@/lib/db";

const CheckoutBodySchema = z.object({
  packId: z.enum(["STARTER_50", "CLOSET_150"]),
});

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = CheckoutBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid credit pack ID." }, { status: 400 });
  }

  const pack = getCreditPackById(parsed.data.packId);
  if (!pack) {
    return NextResponse.json({ error: "Unknown credit pack." }, { status: 404 });
  }

  // Local / CI mock checkout: immediately grants credits idempotently
  if (isBillingMockMode()) {
    const paymentId = `mock_${crypto.randomUUID()}`;
    const result = await grantPurchasedCredits({
      userId: auth.user.id,
      amount: pack.credits,
      provider: getPaymentProviderName(),
      externalPaymentId: paymentId,
      upgradeToPro: true,
    });
    return NextResponse.json({
      provider: "mock",
      sessionId: paymentId,
      mockGranted: true,
      creditsAdded: pack.credits,
      newBalance: result.newBalance,
    });
  }

  const origin = new URL(request.url).origin;
  try {
    const session = await getPaymentProvider().createCheckoutSession({
      userId: auth.user.id,
      userEmail: auth.user.email,
      pack,
      successUrl: `${origin}/?checkout=success`,
      cancelUrl: `${origin}/?checkout=cancelled`,
    });
    return NextResponse.json(session);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not initiate checkout." },
      { status: 502 }
    );
  }
}
