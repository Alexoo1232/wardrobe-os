import { prisma } from "@/lib/db";

export interface SpendResult {
  ok: true;
  newBalance: number;
  transactionId: string;
}

export interface InsufficientCreditsResult {
  ok: false;
  currentBalance: number;
}

/**
 * Atomically deducts credits inside a transaction using a guarded updateMany
 * (`creditBalance: { gte: cost }`) so concurrent requests can never race into a negative balance.
 */
export async function spendCreditsForRemake(params: {
  userId: string;
  garmentId: string;
  cost: number;
  provider: string;
}): Promise<SpendResult | InsufficientCreditsResult> {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: {
        id: params.userId,
        creditBalance: { gte: params.cost },
      },
      data: {
        creditBalance: { decrement: params.cost },
      },
    });

    if (updated.count === 0) {
      const user = await tx.user.findUnique({
        where: { id: params.userId },
        select: { creditBalance: true },
      });
      return { ok: false, currentBalance: user?.creditBalance ?? 0 };
    }

    const txn = await tx.creditTransaction.create({
      data: {
        userId: params.userId,
        amount: -Math.abs(params.cost),
        reason: "STUDIO_REMAKE",
        garmentId: params.garmentId,
        provider: params.provider,
      },
    });

    const user = await tx.user.findUnique({
      where: { id: params.userId },
      select: { creditBalance: true },
    });

    return {
      ok: true,
      newBalance: user?.creditBalance ?? 0,
      transactionId: txn.id,
    };
  });
}

export async function refundCreditsForFailedRemake(params: {
  userId: string;
  garmentId: string;
  cost: number;
  provider: string;
}): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: params.userId },
      data: { creditBalance: { increment: Math.abs(params.cost) } },
      select: { creditBalance: true },
    });
    await tx.creditTransaction.create({
      data: {
        userId: params.userId,
        amount: Math.abs(params.cost),
        reason: "REFUND_FAILED_REMAKE",
        garmentId: params.garmentId,
        provider: params.provider,
      },
    });
    return user.creditBalance;
  });
}

/**
 * Idempotent credit grant for Polar / Paddle / Stripe payment webhooks.
 * Unique `externalPaymentId` guarantees duplicate webhook deliveries never double-credit.
 */
export async function grantPurchasedCredits(params: {
  userId: string;
  amount: number;
  provider: "stripe" | "polar" | "paddle";
  externalPaymentId: string;
  upgradeToPro?: boolean;
}): Promise<{ applied: boolean; newBalance: number }> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.creditTransaction.findUnique({
      where: { externalPaymentId: params.externalPaymentId },
    });
    if (existing) {
      const user = await tx.user.findUnique({
        where: { id: params.userId },
        select: { creditBalance: true },
      });
      return { applied: false, newBalance: user?.creditBalance ?? 0 };
    }

    const user = await tx.user.update({
      where: { id: params.userId },
      data: {
        creditBalance: { increment: Math.abs(params.amount) },
        ...(params.upgradeToPro ? { tier: "PRO" } : {}),
      },
      select: { creditBalance: true },
    });

    await tx.creditTransaction.create({
      data: {
        userId: params.userId,
        amount: Math.abs(params.amount),
        reason: "PACK_PURCHASE",
        provider: params.provider,
        externalPaymentId: params.externalPaymentId,
      },
    });

    return { applied: true, newBalance: user.creditBalance };
  });
}

