import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getServerSession } from "@/lib/security/server-auth";
import { authorizeAccess } from "@/lib/security/policy";
import { hashPassword, isPasswordHashed } from "@/lib/security/crypto";
import { logAuditEvent, extractRequestMeta } from "@/lib/security/audit";
import type { ActorRole } from "@/lib/security/session-token";

export async function GET(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  const authz = authorizeAccess(
    session,
    "admin:users_read_all",
    { type: "profile" },
    { ipAddress, method: "GET" }
  );

  if (!authz.allowed) {
    await logAuditEvent({
      actorId: authz.subject.userId,
      actorUsername: authz.subject.username,
      actorRole: authz.subject.role,
      authMethod: authz.subject.authMethod,
      action: "ADMIN_USERS_READ_DENIED",
      resourceType: "profile",
      decision: "DENY",
      policyId: authz.policyId,
      status: "BLOCKED",
      ipAddress,
      userAgent,
      details: { reason: authz.reason },
    });
    return NextResponse.json({ error: authz.reason }, { status: 403 });
  }

  try {
    const supabase = await createClient();
    const { data: usersData, error: usersError } = await supabase
      .from("profiles")
      .select("id, username, password, email, role, teacher_id, is_active, created_at")
      .order("role")
      .order("username");

    if (usersError) throw usersError;

    type RawUserRow = {
      id: string;
      username: string;
      password: string;
      email: string | null;
      role: string;
      teacher_id: string | null;
      is_active: boolean;
      created_at: string;
    };
    const typedUsers = (usersData || []) as RawUserRow[];

    const users = typedUsers.map((u) => {
      const teacher = typedUsers.find((t) => t.id === u.teacher_id);
      return {
        id: u.id,
        username: u.username,
        email: u.email,
        role: u.role,
        teacher_id: u.teacher_id,
        teacher_name: teacher?.username || null,
        is_active: u.is_active,
        created_at: u.created_at,
        password_hashed: isPasswordHashed(u.password),
      };
    });

    const { data: progressData } = await supabase
      .from("user_progress")
      .select("*");

    type ProgressRow = {
      id: string;
      user_id: string;
      name: string | null;
      xp: number;
      hearts: number;
      points: number;
      streak: number;
    };
    const typedProgress = (progressData || []) as ProgressRow[];

    const progress = await Promise.all(
      typedProgress.map(async (p) => {
        const student = users.find((u) => u.id === p.user_id);
        const displayName = p.name || student?.username || "Unknown";
        const [hijaiyah, stories, hadith, iqro] = await Promise.all([
          supabase
            .from("hijaiyah_progress")
            .select("id", { count: "exact" })
            .eq("user_id", p.user_id)
            .eq("completed", true),
          supabase
            .from("story_progress")
            .select("id", { count: "exact" })
            .eq("user_id", p.user_id)
            .eq("completed", true),
          supabase
            .from("hadith_progress")
            .select("id", { count: "exact" })
            .eq("user_id", p.user_id)
            .eq("completed", true),
          supabase
            .from("iqro_progress")
            .select("id", { count: "exact" })
            .eq("user_id", p.user_id)
            .eq("completed", true),
        ]);

        return {
          ...p,
          student_name: displayName,
          hijaiyah_completed: hijaiyah.count || 0,
          stories_completed: stories.count || 0,
          hadith_completed: hadith.count || 0,
          iqro_completed: iqro.count || 0,
        };
      })
    );

    return NextResponse.json({ users, progress });
  } catch (err) {
    console.error("Admin GET users error:", err);
    return NextResponse.json({ error: "Gagal memuat data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  const authz = authorizeAccess(
    session,
    "admin:users_create",
    { type: "profile" },
    { ipAddress, method: "POST" }
  );

  if (!authz.allowed) {
    await logAuditEvent({
      actorId: authz.subject.userId,
      actorUsername: authz.subject.username,
      actorRole: authz.subject.role,
      authMethod: authz.subject.authMethod,
      action: "ADMIN_USER_CREATE_DENIED",
      resourceType: "profile",
      decision: "DENY",
      policyId: authz.policyId,
      status: "BLOCKED",
      ipAddress,
      userAgent,
      details: { reason: authz.reason },
    });
    return NextResponse.json({ error: authz.reason }, { status: 403 });
  }

  try {
    const body = await request.json();
    const username = String(body.username || "").toLowerCase().trim();
    const password = String(body.password || "");
    const email = body.email ? String(body.email).trim() : null;
    const role = (body.role || "student") as ActorRole;
    const teacherId =
      role === "student" && body.teacher_id ? String(body.teacher_id) : null;
    const isActive = body.is_active !== undefined ? Boolean(body.is_active) : true;

    if (!username || !password) {
      return NextResponse.json(
        { error: "Username dan password wajib diisi" },
        { status: 400 }
      );
    }

    if (password.length < 4) {
      return NextResponse.json(
        { error: "Password minimal 4 karakter" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: existingUser } = await supabase
      .from("profiles")
      .select("id")
      .eq("username", username)
      .single();

    if (existingUser) {
      return NextResponse.json(
        { error: "Username sudah digunakan" },
        { status: 409 }
      );
    }

    const newUserId = crypto.randomUUID();
    const hashedPassword = hashPassword(password);

    const { error: profileError } = await (
      supabase.from("profiles") as ReturnType<typeof supabase.from>
    ).insert({
      id: newUserId,
      username,
      password: hashedPassword,
      email,
      role,
      teacher_id: teacherId,
      is_active: isActive,
    } as never);

    if (profileError) throw profileError;

    await (
      supabase.from("user_progress") as ReturnType<typeof supabase.from>
    ).insert({
      user_id: newUserId,
      name: username,
      hearts: 5,
      xp: 0,
      points: 100,
      streak: 0,
    } as never);

    await logAuditEvent({
      actorId: authz.subject.userId,
      actorUsername: authz.subject.username,
      actorRole: authz.subject.role,
      authMethod: authz.subject.authMethod,
      action: "ADMIN_USER_CREATE",
      resourceType: "profile",
      resourceId: newUserId,
      decision: "ALLOW",
      policyId: authz.policyId,
      status: "SUCCESS",
      ipAddress,
      userAgent,
      details: {
        createdUsername: username,
        createdRole: role,
        teacherId,
        isActive,
      },
    });

    return NextResponse.json({ success: true, userId: newUserId });
  } catch (err) {
    console.error("Admin CREATE user error:", err);
    return NextResponse.json({ error: "Gagal membuat user" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  try {
    const body = await request.json();
    const targetId = String(body.id || "");
    if (!targetId) {
      return NextResponse.json({ error: "User ID wajib diisi" }, { status: 400 });
    }

    const isActiveTarget =
      body.is_active !== undefined ? Boolean(body.is_active) : undefined;

    const authz = authorizeAccess(
      session,
      "admin:users_update",
      {
        type: "profile",
        ownerId: targetId,
        isActiveTarget,
      },
      { ipAddress, method: "PATCH" }
    );

    if (!authz.allowed) {
      await logAuditEvent({
        actorId: authz.subject.userId,
        actorUsername: authz.subject.username,
        actorRole: authz.subject.role,
        authMethod: authz.subject.authMethod,
        action: "ADMIN_USER_UPDATE_DENIED",
        resourceType: "profile",
        resourceId: targetId,
        decision: "DENY",
        policyId: authz.policyId,
        status: "BLOCKED",
        ipAddress,
        userAgent,
        details: { reason: authz.reason },
      });
      return NextResponse.json({ error: authz.reason }, { status: 403 });
    }

    const role = (body.role || "student") as ActorRole;
    const updateData: Record<string, unknown> = {
      email: body.email ? String(body.email).trim() : null,
      is_active: Boolean(body.is_active),
      role,
      teacher_id:
        role === "student" && body.teacher_id ? String(body.teacher_id) : null,
    };

    if (body.password && String(body.password).length > 0) {
      if (String(body.password).length < 4) {
        return NextResponse.json(
          { error: "Password minimal 4 karakter" },
          { status: 400 }
        );
      }
      updateData.password = hashPassword(String(body.password));
    }

    const supabase = await createClient();
    const { error } = await (
      supabase.from("profiles") as ReturnType<typeof supabase.from>
    )
      .update(updateData as never)
      .eq("id", targetId);

    if (error) throw error;

    await logAuditEvent({
      actorId: authz.subject.userId,
      actorUsername: authz.subject.username,
      actorRole: authz.subject.role,
      authMethod: authz.subject.authMethod,
      action: "ADMIN_USER_UPDATE",
      resourceType: "profile",
      resourceId: targetId,
      decision: "ALLOW",
      policyId: authz.policyId,
      status: "SUCCESS",
      ipAddress,
      userAgent,
      details: {
        updatedRole: role,
        isActive: updateData.is_active,
        passwordUpdated: Boolean(body.password),
      },
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Admin PATCH user error:", err);
    return NextResponse.json({ error: "Gagal memperbarui user" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  try {
    const targetId = request.nextUrl.searchParams.get("id") || "";
    if (!targetId) {
      return NextResponse.json({ error: "User ID wajib diisi" }, { status: 400 });
    }

    const authz = authorizeAccess(
      session,
      "admin:users_delete",
      { type: "profile", ownerId: targetId },
      { ipAddress, method: "DELETE" }
    );

    if (!authz.allowed) {
      await logAuditEvent({
        actorId: authz.subject.userId,
        actorUsername: authz.subject.username,
        actorRole: authz.subject.role,
        authMethod: authz.subject.authMethod,
        action: "ADMIN_USER_DELETE_DENIED",
        resourceType: "profile",
        resourceId: targetId,
        decision: "DENY",
        policyId: authz.policyId,
        status: "BLOCKED",
        ipAddress,
        userAgent,
        details: { reason: authz.reason },
      });
      return NextResponse.json({ error: authz.reason }, { status: 403 });
    }

    const supabase = await createClient();
    const { error } = await supabase
      .from("profiles")
      .delete()
      .eq("id", targetId);

    if (error) throw error;

    await logAuditEvent({
      actorId: authz.subject.userId,
      actorUsername: authz.subject.username,
      actorRole: authz.subject.role,
      authMethod: authz.subject.authMethod,
      action: "ADMIN_USER_DELETE",
      resourceType: "profile",
      resourceId: targetId,
      decision: "ALLOW",
      policyId: authz.policyId,
      status: "SUCCESS",
      ipAddress,
      userAgent,
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Admin DELETE user error:", err);
    return NextResponse.json({ error: "Gagal menghapus user" }, { status: 500 });
  }
}
