import { NextRequest, NextResponse } from "next/server";
import { randomBase64Url, sha256Base64Url } from "@/lib/security/crypto";
import {
  OIDC_CLIENT_ID,
  OIDC_COOKIE_TX,
  sealOidcTransaction,
} from "@/lib/security/oidc";

/**
 * Relying Party (RP) OIDC Initiation Endpoint
 * Generates PKCE code_verifier & code_challenge (S256), CSRF state, and OIDC nonce,
 * seals them into an HttpOnly cookie, and redirects to the Authorization Endpoint.
 */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const redirectAfterLogin =
    request.nextUrl.searchParams.get("redirect") || "/learn";

  const state = randomBase64Url(24);
  const nonce = randomBase64Url(24);
  const codeVerifier = randomBase64Url(32);
  const codeChallenge = sha256Base64Url(codeVerifier);

  const sealedTx = sealOidcTransaction({
    state,
    nonce,
    codeVerifier,
    redirectAfterLogin,
    createdAt: Date.now(),
  });

  const authorizeUrl = new URL("/api/oauth/authorize", origin);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", OIDC_CLIENT_ID);
  authorizeUrl.searchParams.set(
    "redirect_uri",
    `${origin}/api/auth/oidc/callback`
  );
  authorizeUrl.searchParams.set("scope", "openid profile email role");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("nonce", nonce);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(OIDC_COOKIE_TX, sealedTx, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}
