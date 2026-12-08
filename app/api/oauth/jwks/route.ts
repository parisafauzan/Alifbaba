import { NextRequest, NextResponse } from "next/server";

/**
 * OIDC JWKS Endpoint Metadata
 * Note: Local demo IdP signs id_token with HS256 (symmetric HMAC-SHA256 key kept server-side)
 * and exposes key metadata here for OIDC Discovery completeness.
 */
export async function GET(request: NextRequest) {
  return NextResponse.json({
    issuer: request.nextUrl.origin,
    keys: [
      {
        kty: "oct",
        kid: "alifbaba-oidc-key-1",
        use: "sig",
        alg: "HS256",
        note: "Symmetric signing key retained securely on server; verification handled by token/userinfo endpoints.",
      },
    ],
  });
}
