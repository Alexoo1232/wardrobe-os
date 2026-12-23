import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  isAuthEnabled,
  parseCookieValue,
  SESSION_COOKIE_NAME,
  verifySessionToken,
  warnIfProductionAuthUnset,
} from "./session";

/**
 * Constant-time passcode check comparing SHA-256 digests so neither
 * length nor prefix timing leaks the configured APP_PASSCODE.
 */
export function verifyPasscode(candidate: string): boolean {
  const expected = process.env.APP_PASSCODE?.trim();
  if (!expected) return false;
  const a = crypto.createHash("sha256").update(candidate.trim(), "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Defense-in-depth auth guard called inside every protected API and media handler.
 * Returns null when authorized, or a 401 NextResponse to return immediately.
 */
export async function requireApiAuth(request: Request): Promise<NextResponse | null> {
  warnIfProductionAuthUnset();
  if (!isAuthEnabled()) return null;

  const token = parseCookieValue(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  const valid = await verifySessionToken(token);
  if (!valid) {
    return NextResponse.json(
      { error: "Unauthorized. Please unlock WARDROBE//OS." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  return null;
}
