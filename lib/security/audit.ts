import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createClient } from "@/lib/supabase/server";
import { sha256Hex, encryptAES256GCM } from "./crypto";
import type { SystemRole } from "./rbac";

export type AuditDecision = "ALLOW" | "DENY";
export type AuditStatus = "SUCCESS" | "FAILURE" | "BLOCKED";

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor_id: string;
  actor_username: string;
  actor_role: SystemRole;
  auth_method: "password" | "oidc" | "system";
  action: string;
  resource_type: string;
  resource_id: string | null;
  decision: AuditDecision;
  policy_id: string;
  status: AuditStatus;
  ip_address: string;
  user_agent: string;
  details: Record<string, unknown>;
  encrypted_context?: string;
  prev_hash: string;
  entry_hash: string;
}

export interface LogAuditInput {
  actorId?: string;
  actorUsername?: string;
  actorRole?: SystemRole;
  authMethod?: "password" | "oidc" | "system";
  action: string;
  resourceType: string;
  resourceId?: string | null;
  decision?: AuditDecision;
  policyId?: string;
  status?: AuditStatus;
  ipAddress?: string;
  userAgent?: string;
  details?: Record<string, unknown>;
  sensitiveContext?: string;
}

const AUDIT_DIR = path.join(process.cwd(), "data");
const AUDIT_FILE = path.join(AUDIT_DIR, "audit-logs.jsonl");
const GENESIS_HASH = "GENESIS_ALIFBABA_AUDIT_CHAIN_V1";

function ensureAuditFile(): void {
  if (!fs.existsSync(AUDIT_DIR)) {
    fs.mkdirSync(AUDIT_DIR, { recursive: true });
  }
  if (!fs.existsSync(AUDIT_FILE)) {
    fs.writeFileSync(AUDIT_FILE, "", "utf8");
  }
}

function readLocalAuditLogs(): AuditLogEntry[] {
  try {
    ensureAuditFile();
    const content = fs.readFileSync(AUDIT_FILE, "utf8").trim();
    if (!content) return [];
    return content
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AuditLogEntry);
  } catch (err) {
    console.error("Failed reading local audit logs:", err);
    return [];
  }
}

function computeEntryHash(entry: Omit<AuditLogEntry, "entry_hash">): string {
  const canonical = JSON.stringify({
    id: entry.id,
    timestamp: entry.timestamp,
    actor_id: entry.actor_id,
    actor_username: entry.actor_username,
    actor_role: entry.actor_role,
    auth_method: entry.auth_method,
    action: entry.action,
    resource_type: entry.resource_type,
    resource_id: entry.resource_id,
    decision: entry.decision,
    policy_id: entry.policy_id,
    status: entry.status,
    ip_address: entry.ip_address,
    details: entry.details,
    prev_hash: entry.prev_hash,
  });
  return sha256Hex(canonical);
}

/**
 * Extract client IP and User-Agent safely from Request headers.
 */
export function extractRequestMeta(request?: Request): {
  ipAddress: string;
  userAgent: string;
} {
  if (!request) {
    return { ipAddress: "127.0.0.1", userAgent: "AlifBaBa-Server" };
  }
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ipAddress = forwarded
    ? forwarded.split(",")[0].trim()
    : realIp || "127.0.0.1";
  const userAgent = request.headers.get("user-agent") || "Unknown";
  return { ipAddress, userAgent };
}

/**
 * Append a tamper-evident audit event to local JSONL store and best-effort to Supabase audit_logs.
 */
export async function logAuditEvent(input: LogAuditInput): Promise<AuditLogEntry> {
  const existing = readLocalAuditLogs();
  const prevHash =
    existing.length > 0 ? existing[existing.length - 1].entry_hash : GENESIS_HASH;

  const baseEntry: Omit<AuditLogEntry, "entry_hash"> = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    actor_id: input.actorId || "anonymous",
    actor_username: input.actorUsername || "guest",
    actor_role: input.actorRole || "guest",
    auth_method: input.authMethod || "password",
    action: input.action,
    resource_type: input.resourceType,
    resource_id: input.resourceId ?? null,
    decision: input.decision || "ALLOW",
    policy_id: input.policyId || "POLICY-DEFAULT",
    status: input.status || "SUCCESS",
    ip_address: input.ipAddress || "127.0.0.1",
    user_agent: input.userAgent || "Unknown",
    details: input.details || {},
    ...(input.sensitiveContext
      ? { encrypted_context: encryptAES256GCM(input.sensitiveContext) }
      : {}),
    prev_hash: prevHash,
  };

  const entry: AuditLogEntry = {
    ...baseEntry,
    entry_hash: computeEntryHash(baseEntry),
  };

  // 1. Persist locally for reliable local demo & monotonic hash chain
  try {
    ensureAuditFile();
    fs.appendFileSync(AUDIT_FILE, `${JSON.stringify(entry)}\n`, "utf8");
  } catch (err) {
    console.error("Failed writing local audit log:", err);
  }

  // 2. Best-effort persist to Supabase `audit_logs` table (if migrated)
  try {
    const supabase = await createClient();
    await (supabase.from("audit_logs") as ReturnType<typeof supabase.from>).insert({
      id: entry.id,
      created_at: entry.timestamp,
      actor_id: entry.actor_id,
      actor_username: entry.actor_username,
      actor_role: entry.actor_role,
      auth_method: entry.auth_method,
      action: entry.action,
      resource_type: entry.resource_type,
      resource_id: entry.resource_id,
      decision: entry.decision,
      policy_id: entry.policy_id,
      status: entry.status,
      ip_address: entry.ip_address,
      user_agent: entry.user_agent,
      details: entry.details,
      encrypted_context: entry.encrypted_context ?? null,
      prev_hash: entry.prev_hash,
      entry_hash: entry.entry_hash,
    } as never);
  } catch {
    // Graceful no-op if Supabase audit_logs table is not yet created
  }

  return entry;
}

/**
 * Retrieve audit logs (newest first) and verify hash-chain integrity.
 */
export function getAuditLogsWithVerification(limit = 200): {
  logs: AuditLogEntry[];
  verification: {
    valid: boolean;
    totalEntries: number;
    brokenAtIndex: number | null;
    message: string;
  };
} {
  const chronological = readLocalAuditLogs();

  let valid = true;
  let brokenAtIndex: number | null = null;
  let expectedPrevHash = GENESIS_HASH;

  for (let i = 0; i < chronological.length; i++) {
    const entry = chronological[i];
    if (entry.prev_hash !== expectedPrevHash) {
      valid = false;
      brokenAtIndex = i;
      break;
    }
    const { entry_hash, ...rest } = entry;
    const recomputed = computeEntryHash(rest);
    if (recomputed !== entry_hash) {
      valid = false;
      brokenAtIndex = i;
      break;
    }
    expectedPrevHash = entry.entry_hash;
  }

  const verification = {
    valid,
    totalEntries: chronological.length,
    brokenAtIndex,
    message:
      chronological.length === 0
        ? "Belum ada entri audit log."
        : valid
        ? `Integritas SHA-256 Hash Chain terverifikasi (${chronological.length} entri utuh, 0 tampering).`
        : `PERINGATAN: Rantai hash terputus/dimodifikasi pada entri ke-${(brokenAtIndex ?? 0) + 1}!`,
  };

  const newestFirst = [...chronological].reverse().slice(0, limit);
  return { logs: newestFirst, verification };
}
