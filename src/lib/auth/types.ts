export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  tier: string;
  creditBalance: number;
}

export interface AuthSession {
  user: AuthUser;
}

export interface IAuthService {
  getSession(request: Request): Promise<AuthSession | null>;
}

export type StudioRemakeMode = "puter" | "credits" | "hybrid";

export function getStudioRemakeMode(): StudioRemakeMode {
  const raw = (
    process.env.NEXT_PUBLIC_STUDIO_REMAKE_MODE ??
    process.env.STUDIO_REMAKE_MODE ??
    "puter"
  )
    .trim()
    .toLowerCase();
  if (raw === "credits" || raw === "hybrid") return raw;
  return "puter";
}

export function getPuterImageModel(): string {
  return process.env.NEXT_PUBLIC_PUTER_IMAGE_MODEL?.trim() || "google/gemini-nano-banana-3";
}

export function getStudioServerProvider(): "nano-banana-3" | "flux-2-klein" {
  const raw = (process.env.STUDIO_SERVER_PROVIDER ?? "nano-banana-3").trim().toLowerCase();
  return raw === "flux-2-klein" ? "flux-2-klein" : "nano-banana-3";
}

export function getSignupBonusCredits(): number {
  const n = Number(process.env.CREDITS_SIGNUP_BONUS ?? 5);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 5;
}

export function getRemakeCreditCost(): number {
  const n = Number(process.env.CREDITS_REMAKE_COST ?? 1);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export function getPaymentProviderName(): "polar" | "paddle" | "stripe" {
  const raw = (process.env.PAYMENT_PROVIDER ?? "polar").trim().toLowerCase();
  if (raw === "paddle" || raw === "stripe") return raw;
  return "polar";
}

export function isBillingMockMode(): boolean {
  return process.env.BILLING_MOCK_MODE === "true";
}

