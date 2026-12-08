import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hashPassword } from "@/lib/security/crypto";
import {
  sealSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from "@/lib/security/session-token";
import { logAuditEvent, extractRequestMeta } from "@/lib/security/audit";

export async function POST(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);

  try {
    const body = await request.json();
    const username = String(body.username || "").toLowerCase().trim();
    const password = String(body.password || "");
    const email = body.email ? String(body.email).trim() : null;
    const teacherCode = String(body.teacherCode || "").trim();

    if (!username || !password) {
      return NextResponse.json(
        { error: "Mohon isi username dan password" },
        { status: 400 }
      );
    }

    if (username.length < 3) {
      return NextResponse.json(
        { error: "Username minimal 3 karakter" },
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

    // Check existing username
    const { data: existingUser } = await supabase
      .from("profiles")
      .select("id")
      .eq("username", username)
      .single();

    if (existingUser) {
      return NextResponse.json(
        { error: "Username sudah digunakan. Pilih yang lain." },
        { status: 409 }
      );
    }

    // Resolve teacher referral code (last 4 characters of teacher's UUID)
    let teacherId: string | null = null;
    if (teacherCode) {
      const { data: teachers } = await supabase
        .from("profiles")
        .select("id")
        .eq("role", "teacher");

      const typedTeachers = (teachers || []) as Array<{ id: string }>;
      const matched = typedTeachers.find(
        (t) => t.id.slice(-4).toUpperCase() === teacherCode.toUpperCase()
      );
      if (!matched) {
        return NextResponse.json(
          { error: "Kode guru tidak ditemukan. Periksa kembali kode yang dimasukkan." },
          { status: 400 }
        );
      }
      teacherId = matched.id;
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
      role: "student",
      teacher_id: teacherId,
      is_active: true,
    } as never);

    if (profileError) {
      console.error("Registration error:", profileError);
      return NextResponse.json(
        { error: "Gagal membuat akun. Coba lagi." },
        { status: 500 }
      );
    }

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

    const sealedToken = await sealSessionToken({
      userId: newUserId,
      username,
      role: "student",
      email,
      teacherId,
      isActive: true,
      authMethod: "password",
    });

    await logAuditEvent({
      actorId: newUserId,
      actorUsername: username,
      actorRole: "student",
      authMethod: "password",
      action: "AUTH_REGISTER_SUCCESS",
      resourceType: "profile",
      resourceId: newUserId,
      decision: "ALLOW",
      policyId: "AUTH-PUBLIC-STUDENT-REGISTER",
      status: "SUCCESS",
      ipAddress,
      userAgent,
      details: {
        teacherId,
        passwordAlgorithm: "scrypt-salted",
      },
    });

    const response = NextResponse.json({
      success: true,
      session: {
        userId: newUserId,
        username,
        role: "student" as const,
        email,
        teacherId,
        authMethod: "password" as const,
      },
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
    console.error("Register API error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat registrasi" },
      { status: 500 }
    );
  }
}
