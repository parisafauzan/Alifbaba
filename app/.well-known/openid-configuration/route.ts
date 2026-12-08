import { NextRequest, NextResponse } from "next/server";
import { buildDiscoveryDocument } from "@/lib/security/oidc";

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  return NextResponse.json(buildDiscoveryDocument(origin), {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
