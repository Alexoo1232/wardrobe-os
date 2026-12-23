import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as webhookPost } from "@/app/api/billing/webhook/route";
import {
  grantPurchasedCredits,
  refundCreditsForFailedRemake,
  spendCreditsForRemake,
} from "@/lib/billing/credits";
import { ensureSqlitePragmas, prisma } from "@/lib/db";

describe("Atomic Credit Ledger & Idempotent Payment Webhooks", () => {
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureSqlitePragmas();
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  async function createTestUser(creditBalance: number) {
    const user = await prisma.user.create({
      data: {
        email: `credits-test-${crypto.randomUUID()}@test.local`,
        name: "Credits Tester",
        tier: "FREE",
        creditBalance,
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  it("reserves credits atomically under concurrency: 5 parallel requests with balance=2 allow strictly 2", async () => {
    const user = await createTestUser(2);

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        spendCreditsForRemake({
          userId: user.id,
          garmentId: `garment-${idx}`,
          cost: 1,
          provider: "nano-banana-3",
        })
      )
    );

    const succeeded = results.filter((r) => r.ok);
    const rejected = results.filter((r) => !r.ok);

    expect(succeeded).toHaveLength(2);
    expect(rejected).toHaveLength(3);

    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(fresh.creditBalance).toBe(0);

    const txns = await prisma.creditTransaction.findMany({ where: { userId: user.id } });
    expect(txns).toHaveLength(2);
    expect(txns.every((t) => t.amount === -1 && t.reason === "STUDIO_REMAKE")).toBe(true);
  });

  it("automatically refunds credit and records REFUND_FAILED_REMAKE when remake fails", async () => {
    const user = await createTestUser(3);

    const spend = await spendCreditsForRemake({
      userId: user.id,
      garmentId: "garment-fail-1",
      cost: 1,
      provider: "nano-banana-3",
    });
    expect(spend.ok).toBe(true);
    if (spend.ok) expect(spend.newBalance).toBe(2);

    const refundedBal = await refundCreditsForFailedRemake({
      userId: user.id,
      garmentId: "garment-fail-1",
      cost: 1,
      provider: "nano-banana-3",
    });
    expect(refundedBal).toBe(3);

    const txns = await prisma.creditTransaction.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
    });
    expect(txns.map((t) => ({ amount: t.amount, reason: t.reason }))).toEqual([
      { amount: -1, reason: "STUDIO_REMAKE" },
      { amount: 1, reason: "REFUND_FAILED_REMAKE" },
    ]);
  });

  it("credits user strictly once when the same externalPaymentId webhook is replayed", async () => {
    const user = await createTestUser(5);
    const paymentId = `pay_${crypto.randomUUID()}`;

    // Direct ledger idempotency check
    const first = await grantPurchasedCredits({
      userId: user.id,
      amount: 50,
      provider: "polar",
      externalPaymentId: paymentId,
    });
    const second = await grantPurchasedCredits({
      userId: user.id,
      amount: 50,
      provider: "polar",
      externalPaymentId: paymentId,
    });

    expect(first.applied).toBe(true);
    expect(first.newBalance).toBe(55);
    expect(second.applied).toBe(false);
    expect(second.newBalance).toBe(55);

    // End-to-end HMAC-signed webhook replay check
    const prevSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    const prevProvider = process.env.PAYMENT_PROVIDER;
    process.env.PAYMENT_WEBHOOK_SECRET = "test-webhook-secret-123";
    process.env.PAYMENT_PROVIDER = "polar";

    try {
      const webhookPayId = `wh_${crypto.randomUUID()}`;
      const rawBody = JSON.stringify({
        externalPaymentId: webhookPayId,
        userId: user.id,
        packId: "CLOSET_150",
      });
      const sig = crypto
        .createHmac("sha256", process.env.PAYMENT_WEBHOOK_SECRET)
        .update(rawBody, "utf8")
        .digest("hex");

      const makeReq = () =>
        new Request("http://localhost:3000/api/billing/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "webhook-signature": sig,
          },
          body: rawBody,
        });

      const res1 = await webhookPost(makeReq());
      expect(res1.status).toBe(200);
      const data1 = await res1.json();
      expect(data1.applied).toBe(true);
      expect(data1.newBalance).toBe(205);

      const res2 = await webhookPost(makeReq());
      expect(res2.status).toBe(200);
      const data2 = await res2.json();
      expect(data2.applied).toBe(false);
      expect(data2.duplicate).toBe(true);
      expect(data2.newBalance).toBe(205);
    } finally {
      if (prevSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
      else process.env.PAYMENT_WEBHOOK_SECRET = prevSecret;
      if (prevProvider === undefined) delete process.env.PAYMENT_PROVIDER;
      else process.env.PAYMENT_PROVIDER = prevProvider;
    }
  });
});
