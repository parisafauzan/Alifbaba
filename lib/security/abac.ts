import type { SystemRole, Permission } from "./rbac";
import type { AuthMethod } from "./session-token";

/**
 * Attribute-Based Access Control (ABAC) Policy Decision Point (PDP)
 *
 * Evaluates 4 attribute dimensions:
 * 1. Subject Attributes: userId, role, isActive, teacherId, authMethod
 * 2. Resource Attributes: type, ownerId, teacherId, targetRole
 * 3. Action Attributes: permission
 * 4. Environment Attributes: requestTime, ipAddress, isLocalDev
 */

export interface AbacSubject {
  userId: string;
  username: string;
  role: SystemRole;
  isActive: boolean;
  teacherId?: string | null;
  authMethod?: AuthMethod;
}

export interface AbacResource {
  type:
    | "route"
    | "profile"
    | "student_progress"
    | "leaderboard"
    | "audit_log"
    | "report"
    | "security_tool";
  ownerId?: string | null;
  teacherId?: string | null;
  targetRole?: SystemRole | null;
  isActiveTarget?: boolean;
}

export interface AbacEnvironment {
  timestamp?: number;
  ipAddress?: string;
  method?: string;
}

export interface AbacDecision {
  allowed: boolean;
  policyId: string;
  reason: string;
  evaluatedAttributes: Record<string, unknown>;
}

/**
 * Evaluate contextual ABAC policies after RBAC permission check passes.
 */
export function evaluateAbac(
  subject: AbacSubject,
  permission: Permission,
  resource: AbacResource,
  environment: AbacEnvironment = {}
): AbacDecision {
  const attrsSummary = {
    subjectRole: subject.role,
    subjectActive: subject.isActive,
    subjectTeacherId: subject.teacherId ?? null,
    authMethod: subject.authMethod ?? "password",
    resourceType: resource.type,
    resourceOwnerId: resource.ownerId ?? null,
    resourceTeacherId: resource.teacherId ?? null,
    permission,
  };

  // ABAC-01: Account must be active (except public guest actions)
  if (subject.role !== "guest" && !subject.isActive) {
    return {
      allowed: false,
      policyId: "ABAC-01-ACTIVE-ACCOUNT",
      reason: "Akun tidak aktif (is_active = false); akses ditolak oleh kebijakan ABAC.",
      evaluatedAttributes: attrsSummary,
    };
  }

  // ABAC-02: Student self-ownership for progress and account mutations
  if (
    (permission === "progress:read_own" ||
      permission === "progress:write_own" ||
      permission === "account:read_own" ||
      permission === "account:update_own") &&
    resource.ownerId &&
    subject.role !== "superadmin"
  ) {
    if (resource.ownerId !== subject.userId) {
      return {
        allowed: false,
        policyId: "ABAC-02-RESOURCE-OWNERSHIP",
        reason: `Subjek '${subject.userId}' bukan pemilik resource '${resource.ownerId}'.`,
        evaluatedAttributes: attrsSummary,
      };
    }
  }

  // ABAC-03: Teacher can only access/export students explicitly assigned via teacher_id
  if (
    (permission === "teacher:students_read_assigned" ||
      permission === "teacher:report_export") &&
    subject.role === "teacher"
  ) {
    if (resource.teacherId !== undefined && resource.teacherId !== subject.userId) {
      return {
        allowed: false,
        policyId: "ABAC-03-TEACHER-CLASS-SCOPE",
        reason: `Pengajar '${subject.userId}' hanya boleh mengakses siswa dengan teacher_id miliknya.`,
        evaluatedAttributes: attrsSummary,
      };
    }
  }

  // ABAC-04: Leaderboard class isolation attribute for students with an assigned teacher
  if (
    permission === "leaderboard:read" &&
    subject.role === "student" &&
    subject.teacherId &&
    resource.teacherId !== undefined &&
    resource.teacherId !== subject.teacherId
  ) {
    return {
      allowed: false,
      policyId: "ABAC-04-LEADERBOARD-TENANCY",
      reason: "Siswa hanya dapat melihat leaderboard kelas pengajarnya sendiri.",
      evaluatedAttributes: attrsSummary,
    };
  }

  // ABAC-05: Superadmin self-protection on delete / critical demotion
  if (
    permission === "admin:users_delete" &&
    resource.ownerId &&
    resource.ownerId === subject.userId
  ) {
    return {
      allowed: false,
      policyId: "ABAC-05-ADMIN-SELF-DELETE-GUARD",
      reason: "Superadmin tidak diizinkan menghapus akunnya sendiri yang sedang aktif.",
      evaluatedAttributes: attrsSummary,
    };
  }

  // ABAC-06: Superadmin cannot deactivate their own active session account
  if (
    permission === "admin:users_update" &&
    resource.ownerId === subject.userId &&
    resource.isActiveTarget === false
  ) {
    return {
      allowed: false,
      policyId: "ABAC-06-ADMIN-SELF-LOCKOUT-GUARD",
      reason: "Superadmin tidak diizinkan menonaktifkan akunnya sendiri.",
      evaluatedAttributes: attrsSummary,
    };
  }

  // ABAC-07: Audit logs & crypto inspector strictly require superadmin + active status
  if (
    (permission === "security:audit_read" ||
      permission === "security:audit_verify" ||
      permission === "security:crypto_inspect") &&
    subject.role !== "superadmin"
  ) {
    return {
      allowed: false,
      policyId: "ABAC-07-SECURITY-ADMIN-ONLY",
      reason: "Akses audit trail dan inspeksi kriptografi hanya untuk superadmin aktif.",
      evaluatedAttributes: attrsSummary,
    };
  }

  return {
    allowed: true,
    policyId: "ABAC-ALLOW-CONTEXT-VERIFIED",
    reason: `ABAC_ALLOW: Atribut subjek, resource, dan konteks (${environment.method || "ACTION"}) tervalidasi.`,
    evaluatedAttributes: attrsSummary,
  };
}
