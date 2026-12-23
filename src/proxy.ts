import { NextResponse, type NextRequest } from "next/server";
import {
  isDevAuthBypassActive,
  SESSION_COOKIE_NAME,
  verifySessionPayload,
  warnIfProductionSecretUnset,
} from "@/lib/auth/session";

const PUBLIC_EXACT_PATHS = new Set([
  "/login",
  "/manifest.json",
  "/favicon.ico",
  "/api/health",
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/logout",
  "/api/auth/status",
  "/api/billing/webhook",
]);

const PUBLIC_PREFIXES = ["/_next/", "/icons/"];

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  warnIfProductionSecretUnset();

  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname) || isDevAuthBypassActive()) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const payload = await verifySessionPayload(token);
  if (payload) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const loginUrl = new URL("/login", request.url);
  const nextPath = `${pathname}${search}`;
  if (nextPath && nextPath !== "/") {
    loginUrl.searchParams.set("next", nextPath);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
