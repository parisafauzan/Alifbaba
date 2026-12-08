import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { verifyPassword, hashPassword } from "@/lib/security/crypto";
import { issueAuthorizationCode, OIDC_CLIENT_ID } from "@/lib/security/oidc";
import { logAuditEvent, extractRequestMeta } from "@/lib/security/audit";
import type { ActorRole } from "@/lib/security/session-token";

interface ConsentBody {
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  decision: "approve" | "deny";
  mode: "credentials" | "demo_actor";
  username?: string;
  password?: string;
  demoUsername?: string;
}

export async function POST(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);

  try {
    const body = (await request.json()) as ConsentBody;

    if (body.clientId !== OIDC_CLIENT_ID || !body.redirectUri) {
      return NextResponse.json({ error: "Invalid OIDC client request" }, { status: 400 });
    }

    if (body.decision === "deny") {
      await logAuditEvent({
        actorId: "anonymous",
        actorUsername: body.username || body.demoUsername || "guest",
        actorRole: "guest",
        authMethod: "oidc",
        action: "OIDC_CONSENT_DENIED",
        resourceType: "oauth_authorize",
        decision: "DENY",
        policyId: "OIDC-USER-CONSENT",
        status: "BLOCKED",
        ipAddress,
        userAgent,
        details: { clientId: body.clientId, scope: body.scope },
      });

      const redirect = new URL(body.redirectUri);
      redirect.searchParams.set("error", "access_denied");
      redirect.searchParams.set("state", body.state);
      return NextResponse.json({ redirectTo: redirect.toString() });
    }

    const supabase = await createClient();
    const targetUsername =
      body.mode === "demo_actor"
        ? (body.demoUsername || "").toLowerCase().trim()
        : (body.username || "").toLowerCase().trim();

    if (!targetUsername) {
      return NextResponse.json({ error: "Username wajib diisi" }, { status: 400 });
    }

    const { data: profile, error } = await supabase
      .from("profiles")
      .select("id, username, password, email, role, teacher_id, is_active")
      .eq("username", targetUsername)
      .single();

    type ProfileRow = {
      id: string;
      username: string;
      password: string;
      email: string | null;
      role: ActorRole;
      teacher_id: string | null;
      is_active: boolean;
    };
    const row = profile as ProfileRow | null;

    if (error || !row) {
      return NextResponse.json(
        { error: "Akun tidak ditemukan di database AlifBaBa." },
        { status: 401 }
      );
    }

    if (!row.is_active) {
      await logAuditEvent({
        actorId: row.id,
        actorUsername: row.username,
        actorRole: row.role,
        authMethod: "oidc",
        action: "OIDC_AUTHORIZE_BLOCKED_INACTIVE",
        resourceType: "oauth_authorize",
        resourceId: row.id,
        decision: "DENY",
        policyId: "ABAC-01-ACTIVE-ACCOUNT",
        status: "BLOCKED",
        ipAddress,
        userAgent,
      });
      return NextResponse.json(
        { error: "Akun dinonaktifkan (is_active = false)." },
        { status: 403 }
      );
    }

    if (body.mode === "credentials") {
      if (!body.password) {
        return NextResponse.json({ error: "Password wajib diisi" }, { status: 400 });
      }
      const pwCheck = verifyPassword(body.password, row.password);
      if (!pwCheck.valid) {
        await logAuditEvent({
          actorId: row.id,
          actorUsername: row.username,
          actorRole: row.role,
          authMethod: "oidc",
          action: "OIDC_IDP_LOGIN_FAILED",
          resourceType: "oauth_authorize",
          resourceId: row.id,
          decision: "DENY",
          policyId: "OIDC-IDP-PASSWORD-VERIFY",
          status: "FAILURE",
          ipAddress,
          userAgent,
        });
        return NextResponse.json(
          { error: "Username atau password salah." },
          { status: 401 }
        );
      }

      if (pwCheck.needsRehash) {
        await (supabase.from("profiles") as ReturnType<typeof supabase.from>)
          .update({ password: hashPassword(body.password) } as never)
          .eq("id", row.id);
      }
    }

    const code = issueAuthorizationCode({
      clientId: body.clientId,
      redirectUri: body.redirectUri,
      scope: body.scope,
      codeChallenge: body.codeChallenge,
      codeChallengeMethod: "S256",
      nonce: body.nonce,
      user: {
        id: row.id,
        username: row.username,
        email: row.email,
        role: row.role,
        teacherId: row.teacher_id,
      },
    });

    await logAuditEvent({
      actorId: row.id,
      actorUsername: row.username,
      actorRole: row.role,
      authMethod: "oidc",
      action: "OIDC_AUTHORIZATION_CODE_ISSUED",
      resourceType: "oauth_authorize",
      resourceId: row.id,
      decision: "ALLOW",
      policyId: "OIDC-PKCE-S256-CONSENT",
      status: "SUCCESS",
      ipAddress,
      userAgent,
      details: {
        clientId: body.clientId,
        scope: body.scope,
        mode: body.mode,
      },
    });

    const redirect = new URL(body.redirectUri);
    redirect.searchParams.set("code", code);
    redirect.searchParams.set("state", body.state);

    return NextResponse.json({ redirectTo: redirect.toString() });
  } catch (err) {
    console.error("OIDC consent error:", err);
    return NextResponse.json({ error: "Internal OIDC consent error" }, { status: 500 });
  }
}
