import { NextRequest, NextResponse } from "next/server";
import { verifyJwt } from "@/lib/security/oidc";

/**
 * OIDC UserInfo Endpoint
 * Validates Bearer access_token and returns standard OIDC claims.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const token = authHeader.slice(7).trim();
  const origin = request.nextUrl.origin;
  const claims = verifyJwt(token, origin, `${origin}/api/oauth/userinfo`);

  if (!claims || claims.token_use !== "access") {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  return NextResponse.json({
    sub: claims.sub,
    preferred_username: claims.preferred_username,
    email: claims.email,
    role: claims.role,
    teacher_id: claims.teacher_id,
  });
}
