import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyPasscode } from "@/lib/auth/guard";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getClientKey,
  recordLoginFailure,
} from "@/lib/auth/rate-limit";
import {
  createSessionToken,
  isAuthEnabled,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  shouldUseSecureCookie,
} from "@/lib/auth/session";

const LoginBodySchema = z.object({
  passcode: z.string().min(1).max(200),
});

export async function POST(request: Request): Promise<NextResponse> {
  if (!isAuthEnabled()) {
    return NextResponse.json({ ok: true, authEnabled: false });
  }

  const clientKey = getClientKey(request);
  const limit = checkLoginRateLimit(clientKey);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: `Too many attempts. Try again in ${limit.retryAfterSeconds}s.`,
        retryAfterSeconds: limit.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(limit.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = LoginBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Passcode is required." }, { status: 400 });
  }

  if (!verifyPasscode(parsed.data.passcode)) {
    recordLoginFailure(clientKey);
    return NextResponse.json(
      { error: "Invalid passcode." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  clearLoginFailures(clientKey);
  const token = await createSessionToken(SESSION_TTL_SECONDS);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: shouldUseSecureCookie(request),
  });
  return response;
}
