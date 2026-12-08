/**
 * Edge & Node Compatible Encrypted Session Token (AES-256-GCM via Web Crypto API)
 *
 * Works in:
 * - Next.js Edge Middleware (middleware.ts)
 * - Next.js API Routes (Node.js runtime)
 * - Server Components
 */

export const SESSION_COOKIE_NAME = "alifbaba_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type AuthMethod = "password" | "oidc";
export type ActorRole = "student" | "teacher" | "superadmin";

export interface EncryptedSessionPayload {
  userId: string;
  username: string;
  role: ActorRole;
  email: string | null;
  teacherId: string | null;
  isActive: boolean;
  authMethod: AuthMethod;
  oidcSub?: string | null;
  iat: number; // issued at (unix seconds)
  exp: number; // expires at (unix seconds)
}

const DEFAULT_DEV_SESSION_SECRET = "alifbaba-local-dev-session-aes256gcm-secret-2026";
const TOKEN_VERSION = "v1";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getWebCryptoAesKey(): Promise<CryptoKey> {
  const secret =
    process.env.ALIFBABA_SESSION_SECRET ||
    process.env.ALIFBABA_ENCRYPTION_KEY ||
    DEFAULT_DEV_SESSION_SECRET;
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.digest(
    "SHA-256",
    encoder.encode(secret)
  );
  return globalThis.crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Seal a session payload into an authenticated AES-256-GCM token.
 * Format: v1.<iv_b64url>.<ciphertext_and_tag_b64url>
 */
export async function sealSessionToken(
  payload: Omit<EncryptedSessionPayload, "iat" | "exp">,
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: EncryptedSessionPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };

  const key = await getWebCryptoAesKey();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(fullPayload));

  const ciphertextBuffer = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );

  const ivStr = toBase64Url(iv);
  const ctStr = toBase64Url(new Uint8Array(ciphertextBuffer));
  return `${TOKEN_VERSION}.${ivStr}.${ctStr}`;
}

/**
 * Unseal and verify an AES-256-GCM session token.
 * Returns null if tampered, expired, or malformed.
 * Also supports legacy plain JSON cookie fallback ONLY if explicitly needed (disabled by default for security;
 * legacy client cookies will cleanly prompt re-login or be refreshed).
 */
export async function unsealSessionToken(
  token: string | undefined | null
): Promise<EncryptedSessionPayload | null> {
  if (!token || typeof token !== "string") return null;

  try {
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) {
      return null;
    }

    const iv = fromBase64Url(parts[1]);
    const ciphertext = fromBase64Url(parts[2]);
    const key = await getWebCryptoAesKey();

    const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );

    const decoded = new TextDecoder().decode(decryptedBuffer);
    const parsed = JSON.parse(decoded) as EncryptedSessionPayload;

    const now = Math.floor(Date.now() / 1000);
    if (!parsed.exp || parsed.exp < now) {
      return null;
    }

    if (!parsed.userId || !parsed.role) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

/**
 * Extract cookie value from raw Cookie header string.
 */
export function extractCookieValue(
  cookieHeader: string,
  cookieName = SESSION_COOKIE_NAME
): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === cookieName) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}
