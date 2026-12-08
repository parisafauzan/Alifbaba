import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/security/server-auth";
import { authorizeAccess } from "@/lib/security/policy";
import type { Permission } from "@/lib/security/rbac";
import {
  getAuditLogsWithVerification,
  logAuditEvent,
  extractRequestMeta,
} from "@/lib/security/audit";

export async function GET(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  const authz = authorizeAccess(
    session,
    "security:audit_read",
    { type: "audit_log" },
    { ipAddress, method: "GET" }
  );

  if (!authz.allowed) {
    await logAuditEvent({
      actorId: authz.subject.userId,
      actorUsername: authz.subject.username,
      actorRole: authz.subject.role,
      authMethod: authz.subject.authMethod,
      action: "AUDIT_LOG_READ_DENIED",
      resourceType: "audit_log",
      decision: "DENY",
      policyId: authz.policyId,
      status: "BLOCKED",
      ipAddress,
      userAgent,
      details: { reason: authz.reason },
    });
    return NextResponse.json({ error: authz.reason }, { status: 403 });
  }

  const limitParam = Number(request.nextUrl.searchParams.get("limit") || "150");
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 500) : 150;
  const result = getAuditLogsWithVerification(limit);

  return NextResponse.json(result);
}

const ACTION_PERMISSION_MAP: Record<string, Permission> = {
  REPORT_EXPORT_EXCEL: "teacher:report_export",
  REPORT_EXPORT_PDF: "teacher:report_export",
  ADMIN_REPORT_EXPORT_EXCEL: "admin:report_export",
  ADMIN_REPORT_EXPORT_PDF: "admin:report_export",
  SHOP_PURCHASE: "shop:purchase",
  LESSON_COMPLETE: "progress:write_own",
};

export async function POST(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = String(body.action || "");
    const resourceType = String(body.resourceType || "activity");
    const resourceId = body.resourceId ? String(body.resourceId) : null;
    const details =
      body.details && typeof body.details === "object"
        ? (body.details as Record<string, unknown>)
        : {};

    const requiredPermission = ACTION_PERMISSION_MAP[action];
    if (!requiredPermission) {
      return NextResponse.json({ error: "Unsupported audit action" }, { status: 400 });
    }

    const authz = authorizeAccess(
      session,
      requiredPermission,
      {
        type: action.includes("REPORT") ? "report" : "student_progress",
        ownerId: session.userId,
        teacherId: session.role === "teacher" ? session.userId : session.teacherId,
      },
      { ipAddress, method: "POST" }
    );

    const entry = await logAuditEvent({
      actorId: session.userId,
      actorUsername: session.username,
      actorRole: session.role,
      authMethod: session.authMethod,
      action,
      resourceType,
      resourceId,
      decision: authz.allowed ? "ALLOW" : "DENY",
      policyId: authz.policyId,
      status: authz.allowed ? "SUCCESS" : "BLOCKED",
      ipAddress,
      userAgent,
      details,
    });

    if (!authz.allowed) {
      return NextResponse.json({ error: authz.reason }, { status: 403 });
    }

    return NextResponse.json({ success: true, entryId: entry.id });
  } catch (err) {
    console.error("Audit POST error:", err);
    return NextResponse.json({ error: "Failed recording audit event" }, { status: 500 });
  }
}
