import crypto from "crypto";

/**
 * Server-side Cryptography Utilities
 * - Password Hashing: Node.js scrypt with 16-byte random salt + timingSafeEqual
 * - Symmetric Encryption: AES-256-GCM (Authenticated Encryption)
 * - Integrity Hashing: SHA-256
 *
 * NOTE: Only import this file in Node.js server contexts (API routes / server services),
 * NEVER in Client Components or Edge Middleware (use session-token.ts for Edge).
 */

const SCRYPT_PREFIX = "scrypt$";
const ENC_PREFIX = "enc:v1:";
const DEFAULT_DEV_ENC_SECRET = "alifbaba-local-dev-aes256-encryption-secret-key-2026";

function getEncryptionKey(): Buffer {
  const secret =
    process.env.ALIFBABA_ENCRYPTION_KEY ||
    process.env.ALIFBABA_SESSION_SECRET ||
    DEFAULT_DEV_ENC_SECRET;
  // Derive a deterministic 32-byte (256-bit) key via SHA-256
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

/**
 * Hash a plaintext password using scrypt with a random 16-byte salt.
 * Output format: scrypt$<saltHex>$<derivedKeyHex>
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${SCRYPT_PREFIX}${salt}$${derivedKey}`;
}

/**
 * Check whether a stored password value is already hashed with scrypt.
 */
export function isPasswordHashed(storedPassword: string | null | undefined): boolean {
  return typeof storedPassword === "string" && storedPassword.startsWith(SCRYPT_PREFIX);
}

/**
 * Verify a candidate password against a stored password.
 * Supports both scrypt-hashed passwords and legacy plaintext passwords
 * (for backward-compatible lazy migration of existing accounts).
 */
export function verifyPassword(
  candidatePassword: string,
  storedPassword: string
): { valid: boolean; needsRehash: boolean } {
  if (!storedPassword || !candidatePassword) {
    return { valid: false, needsRehash: false };
  }

  if (isPasswordHashed(storedPassword)) {
    const parts = storedPassword.split("$");
    if (parts.length !== 3) {
      return { valid: false, needsRehash: false };
    }
    const [, salt, originalHashHex] = parts;
    const derivedKey = crypto.scryptSync(candidatePassword, salt, 64);
    const originalBuffer = Buffer.from(originalHashHex, "hex");
    if (derivedKey.length !== originalBuffer.length) {
      return { valid: false, needsRehash: false };
    }
    return {
      valid: crypto.timingSafeEqual(derivedKey, originalBuffer),
      needsRehash: false,
    };
  }

  // Backward-compatible legacy plaintext check using timing-safe comparison
  const candidateBuf = Buffer.from(candidatePassword, "utf8");
  const storedBuf = Buffer.from(storedPassword, "utf8");
  if (candidateBuf.length !== storedBuf.length) {
    return { valid: false, needsRehash: false };
  }
  const match = crypto.timingSafeEqual(candidateBuf, storedBuf);
  return { valid: match, needsRehash: match };
}

/**
 * Encrypt plaintext data using AES-256-GCM.
 * Output format: enc:v1:<ivHex>:<authTagHex>:<ciphertextHex>
 */
export function encryptAES256GCM(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12); // Recommended 96-bit IV for GCM
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Decrypt an AES-256-GCM encrypted payload.
 * If the input is not prefixed with enc:v1:, returns it as-is for backward compatibility.
 */
export function decryptAES256GCM(payload: string): string {
  if (!payload || !payload.startsWith(ENC_PREFIX)) {
    return payload;
  }

  const raw = payload.slice(ENC_PREFIX.length);
  const parts = raw.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted payload format");
  }

  const [ivHex, authTagHex, ciphertextHex] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const ciphertext = Buffer.from(ciphertextHex, "hex");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/**
 * Compute SHA-256 hex digest (used for audit hash-chaining and PKCE verification).
 */
export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Compute SHA-256 base64url digest (RFC 7636 PKCE S256).
 */
export function sha256Base64Url(input: string): string {
  return crypto
    .createHash("sha256")
    .update(input, "utf8")
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Generate cryptographically secure random base64url string.
 */
export function randomBase64Url(bytes = 32): string {
  return crypto
    .randomBytes(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Sign a payload using HMAC-SHA256 (base64url).
 */
export function hmacSign(data: string, secretOverride?: string): string {
  const secret =
    secretOverride ||
    process.env.ALIFBABA_SESSION_SECRET ||
    DEFAULT_DEV_ENC_SECRET;
  return crypto
    .createHmac("sha256", secret)
    .update(data, "utf8")
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Verify an HMAC-SHA256 signature with timing-safe equality.
 */
export function hmacVerify(
  data: string,
  signature: string,
  secretOverride?: string
): boolean {
  const expected = hmacSign(data, secretOverride);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
