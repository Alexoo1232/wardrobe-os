import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveSupabaseAccessToken } from "@/lib/auth/guard";
import { verifyPassword } from "@/lib/auth/password";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  shouldUseSecureCookie,
} from "@/lib/auth/session";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rateLimit";

const EmailLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(200),
});

const SupabaseExchangeSchema = z.object({
  supabaseAccessToken: z.string().min(10),
});

export async function POST(request: Request): Promise<NextResponse> {
  await ensureSqlitePragmas();

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "local";
  const rl = await checkRateLimit({
    namespace: "auth-login",
    identifier: ip,
    limit: 15,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: `Too many login attempts. Try again in ${rl.retryAfterSeconds}s.`,
        retryAfterSeconds: rl.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(rl.retryAfterSeconds),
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

  // Path A: Supabase OAuth / Email access token exchange
  const sbParsed = SupabaseExchangeSchema.safeParse(body);
  if (sbParsed.success) {
    const sbUser = await resolveSupabaseAccessToken(sbParsed.data.supabaseAccessToken);
    if (!sbUser) {
      return NextResponse.json({ error: "Invalid Supabase session token." }, { status: 401 });
    }
    const token = await createSessionToken(sbUser.id, SESSION_TTL_SECONDS);
    const response = NextResponse.json({ ok: true, user: sbUser });
    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
      secure: shouldUseSecureCookie(request),
    });
    return response;
  }

  // Path B: Built-in Email & Password login
  const parsed = EmailLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid email and password are required." }, { status: 400 });
  }

  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return NextResponse.json(
      { error: "Invalid email or password." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = await createSessionToken(user.id, SESSION_TTL_SECONDS);
  const response = NextResponse.json({
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      tier: user.tier,
      creditBalance: user.creditBalance,
    },
  });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: shouldUseSecureCookie(request),
  });
  return response;
}
