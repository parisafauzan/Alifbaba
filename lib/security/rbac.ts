/**
 * Role-Based Access Control (RBAC) Matrix for AlifBaBa
 *
 * Actors:
 * - guest: Unauthenticated user (public routes, login, register, OIDC initiate)
 * - student: Learner (learn, hijaiyah, iqro, hadith, stories, quests, shop, leaderboard, own account)
 * - teacher: Instructor (dashboard monitoring & exporting assigned students' progress)
 * - superadmin: System administrator (full user CRUD, role assignment, audit trail, security center)
 */

export type SystemRole = "guest" | "student" | "teacher" | "superadmin";

export type Permission =
  | "public:read"
  | "auth:login"
  | "auth:register"
  | "auth:oidc"
  | "learn:read"
  | "progress:read_own"
  | "progress:write_own"
  | "shop:purchase"
  | "leaderboard:read"
  | "account:read_own"
  | "account:update_own"
  | "teacher:dashboard_read"
  | "teacher:students_read_assigned"
  | "teacher:report_export"
  | "admin:dashboard_read"
  | "admin:users_read_all"
  | "admin:users_create"
  | "admin:users_update"
  | "admin:users_delete"
  | "admin:progress_read_all"
  | "admin:report_export"
  | "security:audit_read"
  | "security:audit_verify"
  | "security:crypto_inspect";

export const RBAC_ROLE_PERMISSIONS: Record<SystemRole, readonly Permission[]> = {
  guest: ["public:read", "auth:login", "auth:register", "auth:oidc"],

  student: [
    "public:read",
    "auth:oidc",
    "learn:read",
    "progress:read_own",
    "progress:write_own",
    "shop:purchase",
    "leaderboard:read",
    "account:read_own",
    "account:update_own",
  ],

  teacher: [
    "public:read",
    "auth:oidc",
    "teacher:dashboard_read",
    "teacher:students_read_assigned",
    "teacher:report_export",
    "account:read_own",
    "account:update_own",
    // Teachers can also view learning content/leaderboard if needed
    "learn:read",
    "leaderboard:read",
  ],

  superadmin: [
    "public:read",
    "auth:oidc",
    "admin:dashboard_read",
    "admin:users_read_all",
    "admin:users_create",
    "admin:users_update",
    "admin:users_delete",
    "admin:progress_read_all",
    "admin:report_export",
    "security:audit_read",
    "security:audit_verify",
    "security:crypto_inspect",
    "account:read_own",
    "account:update_own",
  ],
};

export interface RbacDecision {
  allowed: boolean;
  role: SystemRole;
  permission: Permission;
  reason: string;
}

/**
 * Evaluate whether a role holds the requested RBAC permission.
 */
export function evaluateRbac(
  role: SystemRole | undefined | null,
  permission: Permission
): RbacDecision {
  const effectiveRole: SystemRole = role || "guest";
  const allowedPermissions = RBAC_ROLE_PERMISSIONS[effectiveRole] || [];
  const allowed = allowedPermissions.includes(permission);

  return {
    allowed,
    role: effectiveRole,
    permission,
    reason: allowed
      ? `RBAC_ALLOW: Role '${effectiveRole}' memiliki permission '${permission}'.`
      : `RBAC_DENY: Role '${effectiveRole}' tidak memiliki permission '${permission}'.`,
  };
}

/**
 * Route-level permission mapping for Next.js Middleware & UI Guards.
 */
export const ROUTE_PERMISSIONS: Array<{
  prefix: string;
  permission: Permission;
  allowedRoles: SystemRole[];
}> = [
  {
    prefix: "/admin",
    permission: "admin:dashboard_read",
    allowedRoles: ["superadmin"],
  },
  {
    prefix: "/dashboard",
    permission: "teacher:dashboard_read",
    allowedRoles: ["teacher"],
  },
  {
    prefix: "/learn",
    permission: "learn:read",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
  {
    prefix: "/hijaiyah",
    permission: "learn:read",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
  {
    prefix: "/stories",
    permission: "learn:read",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
  {
    prefix: "/hadith",
    permission: "learn:read",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
  {
    prefix: "/iqro",
    permission: "learn:read",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
  {
    prefix: "/quests",
    permission: "learn:read",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
  {
    prefix: "/shop",
    permission: "shop:purchase",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
  {
    prefix: "/leaderboard",
    permission: "leaderboard:read",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
  {
    prefix: "/account",
    permission: "account:read_own",
    allowedRoles: ["student", "teacher", "superadmin"],
  },
];
