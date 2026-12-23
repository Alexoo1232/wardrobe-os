import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/guard";
import { isDevAuthBypassActive, isSupabaseAuthConfigured } from "@/lib/auth/session";
import {
  getPaymentProviderName,
  getPuterImageModel,
  getRemakeCreditCost,
  getStudioRemakeMode,
  getStudioServerProvider,
  isBillingMockMode,
} from "@/lib/auth/types";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getAuthenticatedUser(request);
  return NextResponse.json(
    {
      authenticated: Boolean(user),
      user,
      devBypass: isDevAuthBypassActive(),
      supabaseEnabled: isSupabaseAuthConfigured(),
      remakeMode: getStudioRemakeMode(),
      puterImageModel: getPuterImageModel(),
      serverRemakeProvider: getStudioServerProvider(),
      remakeCreditCost: getRemakeCreditCost(),
      paymentProvider: getPaymentProviderName(),
      billingMockMode: isBillingMockMode(),
      mockMode: process.env.AI_MOCK_MODE === "true",
      storageDriver: (process.env.STORAGE_DRIVER ?? "local").toLowerCase(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
