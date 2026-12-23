import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  shouldUseSecureCookie,
} from "@/lib/auth/session";
import { getSignupBonusCredits } from "@/lib/auth/types";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rateLimit";

const RegisterSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  name: z.string().trim().min(1).max(80).optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  await ensureSqlitePragmas();

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "local";
  const rl = await checkRateLimit({
    namespace: "auth-register",
    identifier: ip,
    limit: 10,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many signup attempts. Retry in ${rl.retryAfterSeconds}s.` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = RegisterSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join("; ") },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "An account with that email already exists." },
      { status: 409 }
    );
  }

  const bonus = getSignupBonusCredits();
  const passwordHash = hashPassword(parsed.data.password);

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email,
        name: parsed.data.name ?? null,
        passwordHash,
        authProvider: "LOCAL",
        tier: "FREE",
        creditBalance: bonus,
      },
    });
    if (bonus > 0) {
      await tx.creditTransaction.create({
        data: {
          userId: created.id,
          amount: bonus,
          reason: "SIGNUP_BONUS",
          provider: "local",
        },
      });
    }
    return created;
  });

  const token = await createSessionToken(user.id, SESSION_TTL_SECONDS);
  const response = NextResponse.json(
    {
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        tier: user.tier,
        creditBalance: user.creditBalance,
      },
    },
    { status: 201 }
  );
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: shouldUseSecureCookie(request),
  });
  return response;
}
