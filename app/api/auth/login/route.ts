import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { verifyPassword, hashPassword, isPasswordHashed } from "@/lib/security/crypto";
import {
  sealSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  type ActorRole,
} from "@/lib/security/session-token";
import { logAuditEvent, extractRequestMeta } from "@/lib/security/audit";

export async function POST(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);

  try {
    const body = await request.json();
    const username = String(body.username || "").toLowerCase().trim();
    const password = String(body.password || "");

    if (!username || !password) {
      return NextResponse.json(
        { error: "Mohon isi username dan password" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("username", username)
      .single();

    type ProfileDbRow = {
      id: string;
      username: string;
      password: string;
      name?: string | null;
      email: string | null;
      role: ActorRole;
      avatar_url?: string | null;
      teacher_id: string | null;
      is_active: boolean;
      created_at: string;
      updated_at?: string;
    };
    const row = data as ProfileDbRow | null;

    if (error && error.code !== "PGRST116") {
      console.error("Supabase login query error:", error);
    }

    if (error || !row) {
      await logAuditEvent({
        actorId: "anonymous",
        actorUsername: username,
        actorRole: "guest",
        authMethod: "password",
        action: "AUTH_LOGIN_FAILED",
        resourceType: "session",
        decision: "DENY",
        policyId: "AUTH-USER-NOT-FOUND",
        status: "FAILURE",
        ipAddress,
        userAgent,
        details: { attemptedUsername: username },
      });
      return NextResponse.json(
        { error: "Username atau password salah" },
        { status: 401 }
      );
    }

    // ABAC-01: Active status check
    if (!row.is_active) {
      await logAuditEvent({
        actorId: row.id,
        actorUsername: row.username,
        actorRole: row.role,
        authMethod: "password",
        action: "AUTH_LOGIN_BLOCKED_INACTIVE",
        resourceType: "session",
        resourceId: row.id,
        decision: "DENY",
        policyId: "ABAC-01-ACTIVE-ACCOUNT",
        status: "BLOCKED",
        ipAddress,
        userAgent,
      });
      return NextResponse.json(
        { error: "Akun tidak aktif. Hubungi admin." },
        { status: 403 }
      );
    }

    const pwCheck = verifyPassword(password, row.password);
    if (!pwCheck.valid) {
      await logAuditEvent({
        actorId: row.id,
        actorUsername: row.username,
        actorRole: row.role,
        authMethod: "password",
        action: "AUTH_LOGIN_FAILED",
        resourceType: "session",
        resourceId: row.id,
        decision: "DENY",
        policyId: "AUTH-PASSWORD-MISMATCH",
        status: "FAILURE",
        ipAddress,
        userAgent,
      });
      return NextResponse.json(
        { error: "Username atau password salah" },
        { status: 401 }
      );
    }

    // Transparent lazy migration: upgrade legacy plaintext password to scrypt hash
    let upgradedToHash = isPasswordHashed(row.password);
    if (pwCheck.needsRehash) {
      const hashed = hashPassword(password);
      const { error: updateErr } = await (
        supabase.from("profiles") as ReturnType<typeof supabase.from>
      )
        .update({ password: hashed } as never)
        .eq("id", row.id);
      if (!updateErr) {
        upgradedToHash = true;
      }
    }

    const sessionPayload = {
      userId: row.id,
      username: row.username,
      role: row.role,
      email: row.email,
      teacherId: row.teacher_id,
      isActive: row.is_active,
      authMethod: "password" as const,
    };

    const sealedToken = await sealSessionToken(sessionPayload);

    await logAuditEvent({
      actorId: row.id,
      actorUsername: row.username,
      actorRole: row.role,
      authMethod: "password",
      action: "AUTH_LOGIN_SUCCESS",
      resourceType: "session",
      resourceId: row.id,
      decision: "ALLOW",
      policyId: "AUTH-PASSWORD-VERIFIED",
      status: "SUCCESS",
      ipAddress,
      userAgent,
      details: {
        passwordHashed: upgradedToHash,
        lazyMigrated: pwCheck.needsRehash,
      },
    });

    const safeProfile = {
      id: row.id,
      username: row.username,
      password: "[REDACTED]",
      name: row.name ?? row.username,
      email: row.email,
      role: row.role,
      avatar_url: row.avatar_url ?? null,
      teacher_id: row.teacher_id,
      is_active: row.is_active,
      created_at: row.created_at,
      updated_at: row.updated_at ?? row.created_at,
    };

    const response = NextResponse.json({
      success: true,
      session: {
        userId: row.id,
        username: row.username,
        role: row.role,
        email: row.email,
        teacherId: row.teacher_id,
        authMethod: "password",
      },
      profile: safeProfile,
    });

    response.cookies.set(SESSION_COOKIE_NAME, sealedToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
      secure: process.env.NODE_ENV === "production",
    });

    return response;
  } catch (err) {
    console.error("Login API error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat login" },
      { status: 500 }
    );
  }
}
