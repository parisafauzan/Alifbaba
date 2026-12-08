import { NextRequest, NextResponse } from "next/server";
import {
  consumeAuthorizationCode,
  signJwt,
  OIDC_CLIENT_ID,
} from "@/lib/security/oidc";

/**
 * OAuth 2.0 + OIDC Token Endpoint
 * Exchanges authorization_code + PKCE code_verifier for access_token + id_token (JWT).
 */
export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let grantType = "";
    let code = "";
    let redirectUri = "";
    let clientId = "";
    let codeVerifier = "";

    if (contentType.includes("application/x-www-form-urlencoded")) {
      const form = await request.formData();
      grantType = String(form.get("grant_type") || "");
      code = String(form.get("code") || "");
      redirectUri = String(form.get("redirect_uri") || "");
      clientId = String(form.get("client_id") || "");
      codeVerifier = String(form.get("code_verifier") || "");
    } else {
      const json = await request.json();
      grantType = String(json.grant_type || "");
      code = String(json.code || "");
      redirectUri = String(json.redirect_uri || "");
      clientId = String(json.client_id || "");
      codeVerifier = String(json.code_verifier || "");
    }

    if (grantType !== "authorization_code") {
      return NextResponse.json(
        { error: "unsupported_grant_type" },
        { status: 400 }
      );
    }

    if (!code || !codeVerifier || clientId !== OIDC_CLIENT_ID || !redirectUri) {
      return NextResponse.json(
        { error: "invalid_request", error_description: "Missing required token parameters" },
        { status: 400 }
      );
    }

    const result = consumeAuthorizationCode(code, codeVerifier, clientId, redirectUri);
    if (!result.ok) {
      return NextResponse.json(
        { error: "invalid_grant", error_description: result.error },
        { status: 400 }
      );
    }

    const { payload } = result;
    const now = Math.floor(Date.now() / 1000);
    const origin = request.nextUrl.origin;

    const idToken = signJwt({
      iss: origin,
      sub: payload.user.id,
      aud: OIDC_CLIENT_ID,
      exp: now + 3600,
      iat: now,
      auth_time: now,
      nonce: payload.nonce,
      preferred_username: payload.user.username,
      email: payload.user.email,
      role: payload.user.role,
      teacher_id: payload.user.teacherId,
      token_use: "id",
    });

    const accessToken = signJwt({
      iss: origin,
      sub: payload.user.id,
      aud: `${origin}/api/oauth/userinfo`,
      exp: now + 3600,
      iat: now,
      auth_time: now,
      preferred_username: payload.user.username,
      email: payload.user.email,
      role: payload.user.role,
      teacher_id: payload.user.teacherId,
      token_use: "access",
    });

    return NextResponse.json(
      {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: 3600,
        id_token: idToken,
        scope: payload.scope,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("OIDC token error:", err);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
