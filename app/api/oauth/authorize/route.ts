import { NextRequest, NextResponse } from "next/server";
import { OIDC_CLIENT_ID } from "@/lib/security/oidc";

/**
 * OAuth 2.0 + OIDC Authorization Endpoint
 * Validates request parameters (client_id, response_type=code, scope=openid..., PKCE S256, state, nonce)
 * and redirects user to the interactive Consent / IdP Sign-In UI (/oauth/consent).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;

  const responseType = searchParams.get("response_type");
  const clientId = searchParams.get("client_id");
  const redirectUri = searchParams.get("redirect_uri");
  const scope = searchParams.get("scope") || "openid profile email role";
  const state = searchParams.get("state");
  const nonce = searchParams.get("nonce");
  const codeChallenge = searchParams.get("code_challenge");
  const codeChallengeMethod = searchParams.get("code_challenge_method");

  if (clientId !== OIDC_CLIENT_ID) {
    return NextResponse.json(
      { error: "unauthorized_client", error_description: "Unknown client_id" },
      { status: 400 }
    );
  }

  if (responseType !== "code") {
    return NextResponse.json(
      { error: "unsupported_response_type", error_description: "Only response_type=code is supported" },
      { status: 400 }
    );
  }

  if (!redirectUri || !redirectUri.startsWith(origin)) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "Invalid or mismatched redirect_uri" },
      { status: 400 }
    );
  }

  if (!scope.split(" ").includes("openid")) {
    return NextResponse.json(
      { error: "invalid_scope", error_description: "OIDC requires 'openid' scope" },
      { status: 400 }
    );
  }

  if (!codeChallenge || codeChallengeMethod !== "S256") {
    return NextResponse.json(
      { error: "invalid_request", error_description: "PKCE with code_challenge_method=S256 is required" },
      { status: 400 }
    );
  }

  if (!state || !nonce) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "Missing state or nonce parameter" },
      { status: 400 }
    );
  }

  const consentUrl = new URL("/oauth/consent", origin);
  consentUrl.searchParams.set("client_id", clientId);
  consentUrl.searchParams.set("redirect_uri", redirectUri);
  consentUrl.searchParams.set("scope", scope);
  consentUrl.searchParams.set("state", state);
  consentUrl.searchParams.set("nonce", nonce);
  consentUrl.searchParams.set("code_challenge", codeChallenge);
  consentUrl.searchParams.set("code_challenge_method", codeChallengeMethod);

  return NextResponse.redirect(consentUrl);
}
