export const SESSION_COOKIE_NAME = "wardrobe_os_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

declare global {
  var __wardrobeAuthWarned: boolean | undefined;
}

export function isAuthEnabled(): boolean {
  return Boolean(process.env.APP_PASSCODE && process.env.APP_PASSCODE.trim().length > 0);
}

export function warnIfProductionAuthUnset(): void {
  if (globalThis.__wardrobeAuthWarned) return;
  if (process.env.NODE_ENV === "production" && !isAuthEnabled()) {
    globalThis.__wardrobeAuthWarned = true;
    console.error(
      "[WARDROBE//OS SECURITY WARNING] APP_PASSCODE is NOT set in production! " +
        "Your wardrobe and private images are accessible without authentication. " +
        "Set APP_PASSCODE and SESSION_SECRET in your environment immediately."
    );
  }
}

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    console.warn(
      "[WARDROBE//OS SECURITY WARNING] SESSION_SECRET is not set in production; using ephemeral process secret."
    );
    return process.env.APP_PASSCODE ? `fallback-${process.env.APP_PASSCODE}-ephemeral` : "wardrobe-os-unset-secret";
  }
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
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function importHmacKey(): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(getSessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function createSessionToken(ttlSeconds: number = SESSION_TTL_SECONDS): Promise<string> {
  const payload = { v: 1, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const payloadB64 = bytesToBase64Url(payloadBytes);

  const key = await importHmacKey();
  const sig = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payloadB64)
  );
  const sigB64 = bytesToBase64Url(new Uint8Array(sig));
  return `${payloadB64}.${sigB64}`;
}

export async function verifySessionToken(token: string | null | undefined): Promise<boolean> {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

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
    if (!valid) return false;

    const decoded = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64))) as {
      v?: number;
      exp?: number;
    };
    if (decoded.v !== 1 || typeof decoded.exp !== "number") return false;
    return decoded.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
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
