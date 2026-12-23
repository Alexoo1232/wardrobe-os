import { NextResponse } from "next/server";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    ok: true,
    service: "WARDROBE//OS",
    mockMode: process.env.AI_MOCK_MODE === "true",
    timestamp: new Date().toISOString(),
  });
}
