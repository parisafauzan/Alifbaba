import { evaluateRbac, type Permission, type SystemRole } from "./rbac";
import {
  evaluateAbac,
  type AbacSubject,
  type AbacResource,
  type AbacEnvironment,
} from "./abac";
import type { EncryptedSessionPayload } from "./session-token";

export interface AuthorizationResult {
  allowed: boolean;
  layer: "RBAC" | "ABAC";
  policyId: string;
  reason: string;
  subject: AbacSubject;
}

/**
 * Convert an encrypted session payload (or null for guest) into an ABAC Subject.
 */
export function sessionToSubject(
  session: EncryptedSessionPayload | null
): AbacSubject {
  if (!session) {
    return {
      userId: "anonymous",
      username: "guest",
      role: "guest",
      isActive: true,
      teacherId: null,
      authMethod: "password",
    };
  }

  return {
    userId: session.userId,
    username: session.username,
    role: session.role as SystemRole,
    isActive: session.isActive,
    teacherId: session.teacherId ?? null,
    authMethod: session.authMethod,
  };
}

/**
 * Combined Policy Enforcement Point (PEP) evaluating RBAC first, then ABAC.
 */
export function authorizeAccess(
  session: EncryptedSessionPayload | null,
  permission: Permission,
  resource: AbacResource,
  environment: AbacEnvironment = {}
): AuthorizationResult {
  const subject = sessionToSubject(session);

  // Layer 1: RBAC
  const rbacResult = evaluateRbac(subject.role, permission);
  if (!rbacResult.allowed) {
    return {
      allowed: false,
      layer: "RBAC",
      policyId: `RBAC-${permission}`,
      reason: rbacResult.reason,
      subject,
    };
  }

  // Layer 2: ABAC
  const abacResult = evaluateAbac(subject, permission, resource, environment);
  if (!abacResult.allowed) {
    return {
      allowed: false,
      layer: "ABAC",
      policyId: abacResult.policyId,
      reason: abacResult.reason,
      subject,
    };
  }

  return {
    allowed: true,
    layer: "ABAC",
    policyId: abacResult.policyId,
    reason: `${rbacResult.reason} | ${abacResult.reason}`,
    subject,
  };
}
