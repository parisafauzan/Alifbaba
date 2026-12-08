import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/security/server-auth";
import { authorizeAccess } from "@/lib/security/policy";
import {
  encryptAES256GCM,
  decryptAES256GCM,
  hashPassword,
  sha256Hex,
} from "@/lib/security/crypto";
import { logAuditEvent, extractRequestMeta } from "@/lib/security/audit";

export async function POST(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  const authz = authorizeAccess(
    session,
    "security:crypto_inspect",
    { type: "security_tool" },
    { ipAddress, method: "POST" }
  );

  if (!authz.allowed || !session) {
    await logAuditEvent({
      actorId: authz.subject.userId,
      actorUsername: authz.subject.username,
      actorRole: authz.subject.role,
      authMethod: authz.subject.authMethod,
      action: "CRYPTO_INSPECT_DENIED",
      resourceType: "security_tool",
      decision: "DENY",
      policyId: authz.policyId,
      status: "BLOCKED",
      ipAddress,
      userAgent,
    });
    return NextResponse.json({ error: authz.reason }, { status: 403 });
  }

  try {
    const body = await request.json();
    const sampleText = String(body.plaintext || "siswa1@alifbaba.local");
    const samplePassword = String(body.passwordSample || "siswa123");

    const encrypted = encryptAES256GCM(sampleText);
    const decrypted = decryptAES256GCM(encrypted);
    const passwordHash = hashPassword(samplePassword);
    const sha256Digest = sha256Hex(sampleText);

    await logAuditEvent({
      actorId: session.userId,
      actorUsername: session.username,
      actorRole: session.role,
      authMethod: session.authMethod,
      action: "CRYPTO_INSPECT",
      resourceType: "security_tool",
      decision: "ALLOW",
      policyId: authz.policyId,
      status: "SUCCESS",
      ipAddress,
      userAgent,
      sensitiveContext: sampleText,
      details: { algorithm: "AES-256-GCM + scrypt + SHA-256" },
    });

    return NextResponse.json({
      algorithm: "AES-256-GCM",
      plaintext: sampleText,
      ciphertext: encrypted,
      decryptedVerification: decrypted,
      scryptPasswordHash: passwordHash,
      sha256Digest,
    });
  } catch (err) {
    console.error("Demo crypto error:", err);
    return NextResponse.json({ error: "Encryption demo failed" }, { status: 500 });
  }
}
