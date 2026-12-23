import { NextResponse } from "next/server";
import {
  isAuthEnabled,
  parseCookieValue,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth/session";

export async function GET(request: Request): Promise<NextResponse> {
  const authEnabled = isAuthEnabled();
  let authenticated = !authEnabled;
  if (authEnabled) {
    const token = parseCookieValue(request.headers.get("cookie"), SESSION_COOKIE_NAME);
    authenticated = await verifySessionToken(token);
  }
  return NextResponse.json(
    {
      authEnabled,
      authenticated,
      mockMode: process.env.AI_MOCK_MODE === "true",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
