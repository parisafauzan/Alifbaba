import {
  encryptAES256GCM,
  decryptAES256GCM,
  hmacSign,
  hmacVerify,
  sha256Base64Url,
  randomBase64Url,
} from "./crypto";
import type { ActorRole } from "./session-token";

/**
 * Local OAuth 2.0 + OpenID Connect (OIDC) Provider & Relying Party Helpers
 * Implements:
 * - Authorization Code Flow with PKCE (RFC 7636, S256)
 * - OpenID Connect Core 1.0 (openid, profile, email, role scopes, nonce, id_token JWT)
 * - Stateless encrypted Authorization Codes with single-use replay protection
 */

export const OIDC_CLIENT_ID = "alifbaba-web-client";
export const OIDC_COOKIE_TX = "alifbaba_oidc_tx";
const OIDC_JWT_SECRET =
  process.env.ALIFBABA_OIDC_SECRET || "alifbaba-local-dev-oidc-jwt-signing-secret-2026";

// Track consumed authorization code JTIs in-memory to block replay attacks
const usedAuthCodes = new Set<string>();

export interface OidcTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectAfterLogin: string;
  createdAt: number;
}

export interface OidcAuthCodePayload {
  jti: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  nonce: string;
  user: {
    id: string;
    username: string;
    email: string | null;
    role: ActorRole;
    teacherId: string | null;
  };
  exp: number;
}

export interface OidcJwtClaims {
  iss: string;
  sub: string;
  aud: string;
  exp: number;
  iat: number;
  nonce?: string;
  preferred_username: string;
  email: string | null;
  role: ActorRole;
  teacher_id: string | null;
  auth_time: number;
  token_use: "id" | "access";
}

function encodeJsonB64Url(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodeJsonB64Url<T>(str: string): T {
  const padded =
    str.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (str.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as T;
}

export function signJwt(claims: OidcJwtClaims): string {
  const header = { alg: "HS256", typ: "JWT", kid: "alifbaba-oidc-key-1" };
  const encodedHeader = encodeJsonB64Url(header);
  const encodedPayload = encodeJsonB64Url(claims);
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = hmacSign(signingInput, OIDC_JWT_SECRET);
  return `${signingInput}.${signature}`;
}

export function verifyJwt(
  token: string,
  expectedIssuer?: string,
  expectedAudience?: string
): OidcJwtClaims | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [encodedHeader, encodedPayload, signature] = parts;
    const signingInput = `${encodedHeader}.${encodedPayload}`;

    if (!hmacVerify(signingInput, signature, OIDC_JWT_SECRET)) {
      return null;
    }

    const claims = decodeJsonB64Url<OidcJwtClaims>(encodedPayload);
    const now = Math.floor(Date.now() / 1000);
    if (!claims.exp || claims.exp < now) {
      return null;
    }
    if (expectedIssuer && claims.iss !== expectedIssuer) {
      return null;
    }
    if (expectedAudience && claims.aud !== expectedAudience) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function sealOidcTransaction(tx: OidcTransaction): string {
  return encryptAES256GCM(JSON.stringify(tx));
}

export function unsealOidcTransaction(sealed: string | undefined): OidcTransaction | null {
  if (!sealed) return null;
  try {
    const raw = decryptAES256GCM(sealed);
    const tx = JSON.parse(raw) as OidcTransaction;
    if (Date.now() - tx.createdAt > 10 * 60 * 1000) {
      return null; // 10 min transaction timeout
    }
    return tx;
  } catch {
    return null;
  }
}

export function issueAuthorizationCode(
  payload: Omit<OidcAuthCodePayload, "jti" | "exp">
): string {
  const fullPayload: OidcAuthCodePayload = {
    ...payload,
    jti: randomBase64Url(16),
    exp: Math.floor(Date.now() / 1000) + 120, // 2 minutes TTL
  };
  return encryptAES256GCM(JSON.stringify(fullPayload));
}

export function consumeAuthorizationCode(
  code: string,
  codeVerifier: string,
  clientId: string,
  redirectUri: string
): { ok: true; payload: OidcAuthCodePayload } | { ok: false; error: string } {
  try {
    const raw = decryptAES256GCM(code);
    const payload = JSON.parse(raw) as OidcAuthCodePayload;
    const now = Math.floor(Date.now() / 1000);

    if (!payload.exp || payload.exp < now) {
      return { ok: false, error: "invalid_grant: authorization code expired" };
    }
    if (usedAuthCodes.has(payload.jti)) {
      return { ok: false, error: "invalid_grant: authorization code already used" };
    }
    if (payload.clientId !== clientId) {
      return { ok: false, error: "invalid_client: client_id mismatch" };
    }
    if (payload.redirectUri !== redirectUri) {
      return { ok: false, error: "invalid_grant: redirect_uri mismatch" };
    }

    // RFC 7636 PKCE S256 check
    const computedChallenge = sha256Base64Url(codeVerifier);
    if (computedChallenge !== payload.codeChallenge) {
      return { ok: false, error: "invalid_grant: PKCE code_verifier mismatch" };
    }

    usedAuthCodes.add(payload.jti);
    return { ok: true, payload };
  } catch {
    return { ok: false, error: "invalid_grant: malformed authorization code" };
  }
}

export function buildDiscoveryDocument(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    userinfo_endpoint: `${origin}/api/oauth/userinfo`,
    jwks_uri: `${origin}/api/oauth/jwks`,
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["HS256"],
    scopes_supported: ["openid", "profile", "email", "role"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
    code_challenge_methods_supported: ["S256"],
    claims_supported: [
      "sub",
      "iss",
      "aud",
      "exp",
      "iat",
      "nonce",
      "preferred_username",
      "email",
      "role",
      "teacher_id",
    ],
  };
}
