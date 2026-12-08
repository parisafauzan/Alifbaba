import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getServerSession } from "@/lib/security/server-auth";
import {
  sealSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  type ActorRole,
} from "@/lib/security/session-token";

export async function GET(request: NextRequest) {
  const session = await getServerSession(request);
  if (!session) {
    return NextResponse.json({ session: null, profile: null });
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", session.userId)
      .single();

    type SafeProfileRow = {
      id: string;
      username: string;
      password?: string;
      name?: string | null;
      email: string | null;
      role: ActorRole;
      avatar_url?: string | null;
      teacher_id: string | null;
      is_active: boolean;
      created_at: string;
      updated_at?: string;
    };
    const profile = data as SafeProfileRow | null;

    if (error || !profile || !profile.is_active) {
      if (error && error.code !== "PGRST116") {
        console.error("Supabase auth/me query error:", error);
      }
      const res = NextResponse.json({ session: null, profile: null });
      res.cookies.delete(SESSION_COOKIE_NAME);
      return res;
    }

    const sanitizedProfile = {
      ...profile,
      name: profile.name ?? profile.username,
      avatar_url: profile.avatar_url ?? null,
      updated_at: profile.updated_at ?? profile.created_at,
      password: "[REDACTED]",
    };

    const currentSessionView = {
      userId: profile.id,
      username: profile.username,
      role: profile.role,
      email: profile.email,
      teacherId: profile.teacher_id,
      authMethod: session.authMethod,
    };

    const res = NextResponse.json({
      session: currentSessionView,
      profile: sanitizedProfile,
    });

    // Sync cookie if role or teacher_id changed in DB
    if (
      profile.role !== session.role ||
      profile.teacher_id !== session.teacherId ||
      profile.is_active !== session.isActive
    ) {
      const updatedToken = await sealSessionToken({
        userId: profile.id,
        username: profile.username,
        role: profile.role,
        email: profile.email,
        teacherId: profile.teacher_id,
        isActive: profile.is_active,
        authMethod: session.authMethod,
        oidcSub: session.oidcSub,
      });
      res.cookies.set(SESSION_COOKIE_NAME, updatedToken, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_TTL_SECONDS,
        secure: process.env.NODE_ENV === "production",
      });
    }

    return res;
  } catch (err) {
    console.error("Auth me error:", err);
    return NextResponse.json({ session: null, profile: null }, { status: 500 });
  }
}
