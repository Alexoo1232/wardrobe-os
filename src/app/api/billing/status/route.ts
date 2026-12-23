import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/guard";
import {
  getPaymentProviderName,
  getRemakeCreditCost,
  getStudioRemakeMode,
  isBillingMockMode,
} from "@/lib/auth/types";
import { CREDIT_PACKS } from "@/lib/billing/packs";
import { ensureSqlitePragmas, prisma } from "@/lib/db";

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser(request);
  if (auth.error) return auth.error;
  await ensureSqlitePragmas();

  const [freshUser, transactions] = await Promise.all([
    prisma.user.findUnique({
      where: { id: auth.user.id },
      select: { id: true, email: true, name: true, tier: true, creditBalance: true },
    }),
    prisma.creditTransaction.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  return NextResponse.json(
    {
      remakeMode: getStudioRemakeMode(),
      remakeCost: getRemakeCreditCost(),
      paymentProvider: getPaymentProviderName(),
      billingMockMode: isBillingMockMode(),
      creditBalance: freshUser?.creditBalance ?? auth.user.creditBalance,
      tier: freshUser?.tier ?? auth.user.tier,
      packs: CREDIT_PACKS,
      transactions: transactions.map((t) => ({
        id: t.id,
        amount: t.amount,
        reason: t.reason,
        garmentId: t.garmentId,
        provider: t.provider,
        externalPaymentId: t.externalPaymentId,
        createdAt: t.createdAt.toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
