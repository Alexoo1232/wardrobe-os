import { NextResponse } from "next/server";
import { ensureSqlitePragmas, prisma } from "@/lib/db";
import {
  DEMO_USER_EMAIL,
  DEMO_USER_NAME,
  isDevAuthBypassActive,
  isSupabaseAuthConfigured,
  parseCookieValue,
  SESSION_COOKIE_NAME,
  verifySessionPayload,
  warnIfProductionSecretUnset,
} from "./session";
import { getSignupBonusCredits, type AuthSession, type AuthUser, type IAuthService } from "./types";

function toAuthUser(u: {
  id: string;
  email: string;
  name: string | null;
  tier: string;
  creditBalance: number;
}): AuthUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    tier: u.tier,
    creditBalance: u.creditBalance,
  };
}

export async function ensureDemoUser(): Promise<AuthUser> {
  await ensureSqlitePragmas();
  const existing = await prisma.user.findUnique({ where: { email: DEMO_USER_EMAIL } });
  if (existing) return toAuthUser(existing);

  const bonus = getSignupBonusCredits();
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: DEMO_USER_EMAIL,
        name: DEMO_USER_NAME,
        authProvider: "LOCAL",
        tier: "FREE",
        creditBalance: bonus,
      },
    });
    if (bonus > 0) {
      await tx.creditTransaction.create({
        data: {
          userId: user.id,
          amount: bonus,
          reason: "SIGNUP_BONUS",
          provider: "local",
        },
      });
    }
    return user;
  });
  return toAuthUser(created);
}

export async function resolveSupabaseAccessToken(accessToken: string): Promise<AuthUser | null> {
  if (!isSupabaseAuthConfigured()) return null;
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/+$/, "");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  try {
    const res = await fetch(`${baseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
      },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const sbUser = (await res.json()) as {
      id?: string;
      email?: string;
      user_metadata?: { full_name?: string; name?: string };
    };
    if (!sbUser.id || !sbUser.email) return null;

    await ensureSqlitePragmas();
    const byExternal = await prisma.user.findUnique({ where: { externalAuthId: sbUser.id } });
    if (byExternal) return toAuthUser(byExternal);

    const normalizedEmail = sbUser.email.trim().toLowerCase();
    const byEmail = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (byEmail) {
      const linked = await prisma.user.update({
        where: { id: byEmail.id },
        data: { externalAuthId: sbUser.id, authProvider: "SUPABASE" },
      });
      return toAuthUser(linked);
    }

    const bonus = getSignupBonusCredits();
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          name: sbUser.user_metadata?.full_name ?? sbUser.user_metadata?.name ?? null,
          authProvider: "SUPABASE",
          externalAuthId: sbUser.id!,
          tier: "FREE",
          creditBalance: bonus,
        },
      });
      if (bonus > 0) {
        await tx.creditTransaction.create({
          data: {
            userId: user.id,
            amount: bonus,
            reason: "SIGNUP_BONUS",
            provider: "supabase",
          },
        });
      }
      return user;
    });
    return toAuthUser(created);
  } catch {
    return null;
  }
}

export async function getAuthenticatedUser(request: Request): Promise<AuthUser | null> {
  warnIfProductionSecretUnset();
  await ensureSqlitePragmas();

  const cookieToken = parseCookieValue(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (cookieToken) {
    const payload = await verifySessionPayload(cookieToken);
    if (payload) {
      const user = await prisma.user.findUnique({ where: { id: payload.uid } });
      if (user) return toAuthUser(user);
    }
  }

  if (isSupabaseAuthConfigured()) {
    const authHeader = request.headers.get("authorization") ?? "";
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      const sbUser = await resolveSupabaseAccessToken(token);
      if (sbUser) return sbUser;
    }
  }

  if (isDevAuthBypassActive()) {
    return ensureDemoUser();
  }

  return null;
}

export class HybridAuthService implements IAuthService {
  async getSession(request: Request): Promise<AuthSession | null> {
    const user = await getAuthenticatedUser(request);
    return user ? { user } : null;
  }
}

export const authService: IAuthService = new HybridAuthService();

export async function requireUser(
  request: Request
): Promise<{ user: AuthUser; error: null } | { user: null; error: NextResponse }> {
  const session = await authService.getSession(request);
  if (!session) {
    return {
      user: null,
      error: NextResponse.json(
        { error: "Unauthorized. Please sign in to WARDROBE//OS." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }
  return { user: session.user, error: null };
}
