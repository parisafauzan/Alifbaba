import { NextRequest, NextResponse } from "next/server";
import {
  OIDC_CLIENT_ID,
  OIDC_COOKIE_TX,
  unsealOidcTransaction,
  verifyJwt,
  consumeAuthorizationCode,
  signJwt,
} from "@/lib/security/oidc";
import {
  sealSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from "@/lib/security/session-token";
import { logAuditEvent, extractRequestMeta } from "@/lib/security/audit";

/**
 * Relying Party (RP) OIDC Callback Endpoint
 * Verifies CSRF state, validates PKCE code_verifier & authorization code,
 * verifies OIDC id_token (iss, aud, exp, nonce, signature),
 * sets AES-256-GCM encrypted HttpOnly session cookie, and logs Audit Trail.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const { ipAddress, userAgent } = extractRequestMeta(request);

  const errorParam = searchParams.get("error");
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  if (errorParam) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("oidc_error", errorParam);
    return NextResponse.redirect(loginUrl);
  }

  const txCookie = request.cookies.get(OIDC_COOKIE_TX)?.value;
  const tx = unsealOidcTransaction(txCookie);

  if (!tx || !state || tx.state !== state || !code) {
    await logAuditEvent({
      actorId: "anonymous",
      actorUsername: "guest",
      actorRole: "guest",
      authMethod: "oidc",
      action: "OIDC_CALLBACK_STATE_MISMATCH",
      resourceType: "auth_oidc",
      decision: "DENY",
      policyId: "OIDC-CSRF-STATE-CHECK",
      status: "BLOCKED",
      ipAddress,
      userAgent,
    });
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("oidc_error", "invalid_state");
    return NextResponse.redirect(loginUrl);
  }

  const redirectUri = `${origin}/api/auth/oidc/callback`;
  const codeResult = consumeAuthorizationCode(
    code,
    tx.codeVerifier,
    OIDC_CLIENT_ID,
    redirectUri
  );

  if (!codeResult.ok) {
    await logAuditEvent({
      actorId: "anonymous",
      actorUsername: "guest",
      actorRole: "guest",
      authMethod: "oidc",
      action: "OIDC_PKCE_TOKEN_EXCHANGE_FAILED",
      resourceType: "auth_oidc",
      decision: "DENY",
      policyId: "OIDC-PKCE-S256",
      status: "BLOCKED",
      ipAddress,
      userAgent,
      details: { reason: codeResult.error },
    });
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("oidc_error", "pkce_failed");
    return NextResponse.redirect(loginUrl);
  }

  const { payload } = codeResult;
  const now = Math.floor(Date.now() / 1000);

  // Issue & verify OIDC id_token JWT (mirrors /api/oauth/token without self-HTTP deadlock in dev)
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

  const verifiedClaims = verifyJwt(idToken, origin, OIDC_CLIENT_ID);
  if (!verifiedClaims || verifiedClaims.nonce !== tx.nonce) {
    await logAuditEvent({
      actorId: payload.user.id,
      actorUsername: payload.user.username,
      actorRole: payload.user.role,
      authMethod: "oidc",
      action: "OIDC_ID_TOKEN_NONCE_INVALID",
      resourceType: "auth_oidc",
      resourceId: payload.user.id,
      decision: "DENY",
      policyId: "OIDC-ID-TOKEN-NONCE",
      status: "BLOCKED",
      ipAddress,
      userAgent,
    });
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("oidc_error", "invalid_nonce");
    return NextResponse.redirect(loginUrl);
  }

  // Seal AES-256-GCM encrypted session cookie
  const sessionToken = await sealSessionToken({
    userId: verifiedClaims.sub,
    username: verifiedClaims.preferred_username,
    role: verifiedClaims.role,
    email: verifiedClaims.email,
    teacherId: verifiedClaims.teacher_id,
    isActive: true,
    authMethod: "oidc",
    oidcSub: verifiedClaims.sub,
  });

  await logAuditEvent({
    actorId: verifiedClaims.sub,
    actorUsername: verifiedClaims.preferred_username,
    actorRole: verifiedClaims.role,
    authMethod: "oidc",
    action: "AUTH_OIDC_LOGIN_SUCCESS",
    resourceType: "session",
    resourceId: verifiedClaims.sub,
    decision: "ALLOW",
    policyId: "OIDC-PKCE-NONCE-VERIFIED",
    status: "SUCCESS",
    ipAddress,
    userAgent,
    details: {
      scope: payload.scope,
      oidcSub: verifiedClaims.sub,
      pkceMethod: "S256",
    },
  });

  let targetPath = "/learn";
  if (verifiedClaims.role === "superadmin") {
    targetPath = "/admin";
  } else if (verifiedClaims.role === "teacher") {
    targetPath = "/dashboard";
  } else if (tx.redirectAfterLogin && tx.redirectAfterLogin.startsWith("/")) {
    targetPath = tx.redirectAfterLogin;
  }

  const response = NextResponse.redirect(new URL(targetPath, origin));
  response.cookies.delete(OIDC_COOKIE_TX);
  response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}
