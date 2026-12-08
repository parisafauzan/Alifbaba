import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getServerSession } from "@/lib/security/server-auth";
import { authorizeAccess } from "@/lib/security/policy";
import { logAuditEvent, extractRequestMeta } from "@/lib/security/audit";

export async function GET(request: NextRequest) {
  const { ipAddress, userAgent } = extractRequestMeta(request);
  const session = await getServerSession(request);

  const authz = authorizeAccess(
    session,
    "teacher:students_read_assigned",
    {
      type: "student_progress",
      teacherId: session?.userId ?? null,
    },
    { ipAddress, method: "GET" }
  );

  if (!authz.allowed || !session) {
    await logAuditEvent({
      actorId: authz.subject.userId,
      actorUsername: authz.subject.username,
      actorRole: authz.subject.role,
      authMethod: authz.subject.authMethod,
      action: "TEACHER_STUDENTS_READ_DENIED",
      resourceType: "student_progress",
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

    // ABAC-03 scope: only students explicitly linked to this teacher via teacher_id
    const { data: studentProfiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, username, email")
      .eq("teacher_id", session.userId)
      .eq("role", "student");

    if (profileError) throw profileError;

    type ProfileRow = { id: string; username: string; email: string | null };
    const profiles = (studentProfiles || []) as ProfileRow[];

    if (profiles.length === 0) {
      return NextResponse.json({ students: [] });
    }

    const studentIds = profiles.map((s) => s.id);

    const [progressRes, hijaiyahRes, storyRes, hadithRes, iqroRes] =
      await Promise.all([
        supabase.from("user_progress").select("*").in("user_id", studentIds),
        supabase
          .from("hijaiyah_progress")
          .select("user_id, completed, score")
          .in("user_id", studentIds),
        supabase
          .from("story_progress")
          .select("user_id, completed, quiz_score")
          .in("user_id", studentIds),
        supabase
          .from("hadith_progress")
          .select("user_id, completed, quiz_score")
          .in("user_id", studentIds),
        supabase
          .from("iqro_progress")
          .select("user_id, completed")
          .in("user_id", studentIds),
      ]);

    type ProgressRow = {
      user_id: string;
      xp: number;
      streak: number;
      last_active_date: string | null;
    };
    type HijaiyahRow = { user_id: string; completed: boolean; score: number };
    type StoryRow = { user_id: string; completed: boolean; quiz_score: number };
    type HadithRow = { user_id: string; completed: boolean; quiz_score: number };
    type IqroRow = { user_id: string; completed: boolean };

    const progress = (progressRes.data || []) as ProgressRow[];
    const hijaiyah = (hijaiyahRes.data || []) as HijaiyahRow[];
    const stories = (storyRes.data || []) as StoryRow[];
    const hadiths = (hadithRes.data || []) as HadithRow[];
    const iqros = (iqroRes.data || []) as IqroRow[];

    const aggregated = profiles.map((student) => {
      const sp = progress.find((p) => p.user_id === student.id);
      const sHijaiyah = hijaiyah.filter((h) => h.user_id === student.id);
      const sStories = stories.filter((s) => s.user_id === student.id);
      const sHadith = hadiths.filter((h) => h.user_id === student.id);
      const sIqro = iqros.filter((i) => i.user_id === student.id);

      const hijaiyahCompleted = sHijaiyah.filter((h) => h.completed).length;
      const hijaiyahAvgScore =
        sHijaiyah.length > 0
          ? sHijaiyah.reduce((sum, h) => sum + (h.score || 0), 0) / sHijaiyah.length
          : 0;

      const storiesCompleted = sStories.filter((s) => s.completed).length;
      const storiesAvgScore =
        sStories.length > 0
          ? sStories.reduce((sum, s) => sum + (s.quiz_score || 0), 0) /
            sStories.length
          : 0;

      const hadithCompleted = sHadith.filter((h) => h.completed).length;
      const hadithAvgScore =
        sHadith.length > 0
          ? sHadith.reduce((sum, h) => sum + (h.quiz_score || 0), 0) /
            sHadith.length
          : 0;

      const iqroCompleted = sIqro.filter((i) => i.completed).length;

      return {
        student_id: student.id,
        student_name: student.username,
        student_email: student.email || "-",
        total_xp: sp?.xp || 0,
        current_streak: sp?.streak || 0,
        hijaiyah_completed: hijaiyahCompleted,
        hijaiyah_avg_score: Math.round(hijaiyahAvgScore),
        stories_completed: storiesCompleted,
        stories_avg_score: Math.round(storiesAvgScore),
        hadith_completed: hadithCompleted,
        hadith_avg_score: Math.round(hadithAvgScore),
        iqro_completed: iqroCompleted,
        last_active: sp?.last_active_date || null,
      };
    });

    await logAuditEvent({
      actorId: session.userId,
      actorUsername: session.username,
      actorRole: session.role,
      authMethod: session.authMethod,
      action: "TEACHER_STUDENTS_VIEW",
      resourceType: "student_progress",
      decision: "ALLOW",
      policyId: authz.policyId,
      status: "SUCCESS",
      ipAddress,
      userAgent,
      details: { studentCount: aggregated.length },
    });

    return NextResponse.json({ students: aggregated });
  } catch (err) {
    console.error("Teacher students API error:", err);
    return NextResponse.json(
      { error: "Gagal memuat data siswa" },
      { status: 500 }
    );
  }
}
