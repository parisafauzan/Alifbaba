import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/security/server-auth";
import { SESSION_COOKIE_NAME } from "@/lib/security/session-token";
import { logAuditEvent, extractRequestMeta } from "@/lib/security/audit";

export async function POST(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  if (session) {
    await logAuditEvent({
      actorId: session.userId,
      actorUsername: session.username,
      actorRole: session.role,
      authMethod: session.authMethod,
      action: "AUTH_LOGOUT",
      resourceType: "session",
      resourceId: session.userId,
      decision: "ALLOW",
      policyId: "AUTH-LOGOUT",
      status: "SUCCESS",
      ipAddress,
      userAgent,
    });
  }

  const response = NextResponse.json({ success: true });
  response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}
