import crypto from "node:crypto";
import { z } from "zod";
import { getPaymentProviderName, isBillingMockMode } from "@/lib/auth/types";
import { getCreditPackById, type CreditPack } from "./packs";

export interface CheckoutSessionResult {
  checkoutUrl: string;
  provider: "polar" | "paddle" | "stripe" | "mock";
  sessionId: string;
  mockGranted?: boolean;
  newBalance?: number;
}

export interface ParsedBillingWebhook {
  userId: string;
  credits: number;
  externalPaymentId: string;
  provider: "polar" | "paddle" | "stripe";
  upgradeToPro: boolean;
}

export interface IPaymentProvider {
  readonly name: "polar" | "paddle" | "stripe";
  createCheckoutSession(params: {
    userId: string;
    userEmail: string;
    pack: CreditPack;
    successUrl: string;
    cancelUrl: string;
  }): Promise<CheckoutSessionResult>;
  verifyAndParseWebhook(request: Request, rawBody: string): Promise<ParsedBillingWebhook>;
}

const GenericWebhookPayloadSchema = z.object({
  id: z.string().min(1).optional(),
  eventId: z.string().min(1).optional(),
  externalPaymentId: z.string().min(1).optional(),
  type: z.string().optional(),
  data: z
    .object({
      id: z.string().min(1).optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
      object: z
        .object({
          id: z.string().min(1).optional(),
          metadata: z.record(z.string(), z.unknown()).optional(),
        })
        .optional(),
    })
    .optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  userId: z.string().min(1).optional(),
  credits: z.union([z.number(), z.string()]).optional(),
  packId: z.string().optional(),
});

function verifyHmacSignature(rawBody: string, secret: string, providedHexOrBase64: string): boolean {
  const cleaned = providedHexOrBase64.replace(/^sha256=/i, "").trim();
  const expectedHex = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const expectedB64 = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");

  const compare = (a: string, b: string) => {
    const ba = Buffer.from(a, "utf8");
    const bb = Buffer.from(b, "utf8");
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  };
  return compare(cleaned, expectedHex) || compare(cleaned, expectedB64);
}

function extractWebhookGrant(
  provider: "polar" | "paddle" | "stripe",
  rawBody: string
): ParsedBillingWebhook {
  const json: unknown = JSON.parse(rawBody);
  const parsed = GenericWebhookPayloadSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Invalid webhook payload: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
  }

  const body = parsed.data;
  const meta =
    body.data?.object?.metadata ??
    body.data?.metadata ??
    body.metadata ??
    {};

  const userId = String(body.userId ?? meta.userId ?? meta.user_id ?? "").trim();
  const packId = String(body.packId ?? meta.packId ?? meta.pack_id ?? "").trim();
  const pack = packId ? getCreditPackById(packId) : undefined;
  const rawCredits = Number(body.credits ?? meta.credits ?? pack?.credits ?? 0);
  const externalPaymentId = String(
    body.externalPaymentId ??
      body.data?.object?.id ??
      body.data?.id ??
      body.eventId ??
      body.id ??
      ""
  ).trim();

  if (!userId) throw new Error("Webhook missing metadata.userId");
  if (!externalPaymentId) throw new Error("Webhook missing externalPaymentId / payment id");
  if (!Number.isFinite(rawCredits) || rawCredits <= 0) {
    throw new Error("Webhook missing positive credit amount or valid packId");
  }

  return {
    userId,
    credits: Math.floor(rawCredits),
    externalPaymentId,
    provider,
    upgradeToPro: true,
  };
}

class PolarPaymentProvider implements IPaymentProvider {
  readonly name = "polar" as const;

  async createCheckoutSession(params: {
    userId: string;
    userEmail: string;
    pack: CreditPack;
    successUrl: string;
    cancelUrl: string;
  }): Promise<CheckoutSessionResult> {
    const apiKey = process.env.PAYMENT_API_KEY?.trim();
    const productId =
      params.pack.id === "CLOSET_150"
        ? process.env.POLAR_PRODUCT_CLOSET_150?.trim()
        : process.env.POLAR_PRODUCT_STARTER_50?.trim();

    if (!apiKey || !productId) {
      throw new Error(
        "Polar checkout requires PAYMENT_API_KEY and POLAR_PRODUCT_STARTER_50 / POLAR_PRODUCT_CLOSET_150 (or set BILLING_MOCK_MODE=true)."
      );
    }

    const res = await fetch("https://api.polar.sh/v1/checkouts/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        product_id: productId,
        customer_email: params.userEmail,
        success_url: params.successUrl,
        metadata: {
          userId: params.userId,
          packId: params.pack.id,
          credits: params.pack.credits,
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`Polar checkout creation failed (${res.status}).`);
    }
    const data = (await res.json()) as { id?: string; url?: string };
    if (!data.url) throw new Error("Polar API did not return a checkout url.");
    return {
      checkoutUrl: data.url,
      provider: "polar",
      sessionId: data.id ?? crypto.randomUUID(),
    };
  }

  async verifyAndParseWebhook(request: Request, rawBody: string): Promise<ParsedBillingWebhook> {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET?.trim();
    if (!secret) {
      if (!isBillingMockMode()) {
        throw new Error("PAYMENT_WEBHOOK_SECRET is not configured.");
      }
      return extractWebhookGrant("polar", rawBody);
    }

    const sigHeader =
      request.headers.get("webhook-signature") ??
      request.headers.get("x-polar-signature") ??
      request.headers.get("x-wardrobe-signature") ??
      "";
    if (!sigHeader || !verifyHmacSignature(rawBody, secret, sigHeader)) {
      throw new Error("Invalid webhook signature.");
    }
    return extractWebhookGrant("polar", rawBody);
  }
}

class GenericHmacPaymentProvider implements IPaymentProvider {
  readonly name: "stripe" | "paddle";

  constructor(name: "stripe" | "paddle") {
    this.name = name;
  }

  async createCheckoutSession(params: {
    userId: string;
    pack: CreditPack;
    successUrl: string;
  }): Promise<CheckoutSessionResult> {
    const baseUrl =
      params.pack.id === "CLOSET_150"
        ? process.env.BILLING_CHECKOUT_URL_CLOSET?.trim()
        : process.env.BILLING_CHECKOUT_URL_STARTER?.trim();
    if (!baseUrl) {
      throw new Error(
        `Configure ${this.name.toUpperCase()} checkout URL or set BILLING_MOCK_MODE=true for local testing.`
      );
    }
    const url = new URL(baseUrl);
    url.searchParams.set("client_reference_id", params.userId);
    return {
      checkoutUrl: url.toString(),
      provider: this.name,
      sessionId: crypto.randomUUID(),
    };
  }

  async verifyAndParseWebhook(request: Request, rawBody: string): Promise<ParsedBillingWebhook> {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET?.trim();
    if (!secret) {
      if (!isBillingMockMode()) {
        throw new Error("PAYMENT_WEBHOOK_SECRET is not configured.");
      }
      return extractWebhookGrant(this.name, rawBody);
    }

    const sig =
      request.headers.get("x-wardrobe-signature") ??
      request.headers.get("stripe-signature") ??
      request.headers.get("paddle-signature") ??
      "";
    if (!sig || !verifyHmacSignature(rawBody, secret, sig)) {
      throw new Error("Invalid webhook signature.");
    }
    return extractWebhookGrant(this.name, rawBody);
  }
}

export function getPaymentProvider(): IPaymentProvider {
  const provider = getPaymentProviderName();
  if (provider === "polar") return new PolarPaymentProvider();
  return new GenericHmacPaymentProvider(provider);
}
