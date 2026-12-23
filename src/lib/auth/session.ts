export const SESSION_COOKIE_NAME = "wardrobe_os_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export const DEMO_USER_EMAIL = "demo@wardrobe.local";
export const DEMO_USER_NAME = "Demo Studio User";

export interface SessionPayload {
  v: 2;
  uid: string;
  exp: number;
}

declare global {
  var __wardrobeSecretWarned: boolean | undefined;
}

/**
 * Local development auto-login bypass.
 * HARD-BLOCKED whenever NODE_ENV === "production" so it can NEVER bypass auth in production.
 */
export function isDevAuthBypassActive(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  return process.env.DEV_AUTH_BYPASS === "true";
}

export function isSupabaseAuthConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

export function warnIfProductionSecretUnset(): void {
  if (globalThis.__wardrobeSecretWarned) return;
  if (process.env.NODE_ENV === "production") {
    const secret = process.env.SESSION_SECRET?.trim() ?? "";
    if (!secret || secret.length < 32 || secret.includes("replace-with")) {
      globalThis.__wardrobeSecretWarned = true;
      console.error(
        "[WARDROBE//OS SECURITY WARNING] SESSION_SECRET is missing or weak in production! " +
          "Set a 64-char random SESSION_SECRET immediately."
      );
    }
    if (process.env.DEV_AUTH_BYPASS === "true") {
      console.warn(
        "[WARDROBE//OS] DEV_AUTH_BYPASS=true is ignored because NODE_ENV === 'production'."
      );
    }
  }
}

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured) return configured;
  return "wardrobe-os-local-dev-secret-do-not-use-in-prod";
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded =
    input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function importHmacKey(): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(getSessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function createSessionToken(
  userId: string,
  ttlSeconds: number = SESSION_TTL_SECONDS
): Promise<string> {
  const payload: SessionPayload = {
    v: 2,
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const payloadB64 = bytesToBase64Url(payloadBytes);

  const key = await importHmacKey();
  const sig = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payloadB64)
  );
  return `${payloadB64}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

export async function verifySessionPayload(
  token: string | null | undefined
): Promise<SessionPayload | null> {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const key = await importHmacKey();
    const sigBytes = base64UrlToBytes(sigB64);
    const sigBuffer = new ArrayBuffer(sigBytes.byteLength);
    new Uint8Array(sigBuffer).set(sigBytes);
    const valid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
      new TextEncoder().encode(payloadB64)
    );
    if (!valid) return null;

    const decoded = JSON.parse(
      new TextDecoder().decode(base64UrlToBytes(payloadB64))
    ) as Partial<SessionPayload>;
    if (
      decoded.v !== 2 ||
      typeof decoded.uid !== "string" ||
      !decoded.uid ||
      typeof decoded.exp !== "number"
    ) {
      return null;
    }
    if (decoded.exp <= Math.floor(Date.now() / 1000)) return null;
    return { v: 2, uid: decoded.uid, exp: decoded.exp };
  } catch {
    return null;
  }
}

export function shouldUseSecureCookie(request: Request): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0].trim().toLowerCase() === "https";
  }
  return request.url.startsWith("https://");
}

export function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(";");
  for (const part of cookies) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}
