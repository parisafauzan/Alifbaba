"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { setSession, clearSession, type SessionData } from "@/lib/session";
import type { Profile } from "@/types/supabase";
import { useUserProgress } from "@/store/use-user-progress";
import { useLessonProgress } from "@/store/use-lesson-progress";

interface AuthContextType {
  session: SessionData | null;
  profile: Profile | null;
  isLoading: boolean;
  signIn: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  signOut: () => void;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  profile: null,
  isLoading: true,
  signIn: async () => ({ success: false, error: "Not initialized" }),
  signOut: () => {},
  refreshProfile: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSessionState] = useState<SessionData | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadUserProgress = useUserProgress((state) => state.loadFromSupabase);
  const resetUserProgress = useUserProgress((state) => state.resetStore);
  const loadLessonProgress = useLessonProgress((state) => state.loadFromSupabase);
  const resetLessonProgress = useLessonProgress((state) => state.resetStore);

  const loadProgressData = async (userId: string) => {
    try {
      await Promise.all([
        loadUserProgress(userId),
        loadLessonProgress(userId),
      ]);
    } catch (error) {
      console.error("Error loading progress data:", error);
    }
  };

  const refreshProfile = async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.session && data.profile) {
        setSession(data.session);
        setSessionState(data.session);
        setProfile(data.profile as Profile);
      }
    } catch (error) {
      console.error("Exception refreshing profile:", error);
    }
  };

  // Sign in via server API (verifies scrypt/legacy password + sets AES-256-GCM HttpOnly cookie + logs Audit Trail)
  const signIn = async (
    username: string,
    password: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        return {
          success: false,
          error: data.error || "Username atau password salah",
        };
      }

      const sessionData = data.session as SessionData;
      const profileData = data.profile as Profile;

      setSession(sessionData);
      setSessionState(sessionData);
      setProfile(profileData);

      await loadProgressData(profileData.id);

      return { success: true };
    } catch (err) {
      console.error("Sign in error:", err);
      return { success: false, error: "Terjadi kesalahan saat login" };
    }
  };

  const signOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors on logout
    }
    clearSession();
    setSessionState(null);
    setProfile(null);
    resetUserProgress();
    resetLessonProgress();
    window.location.replace("/");
  };

  useEffect(() => {
    const initSession = async () => {
      setIsLoading(true);

      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data.session && data.profile) {
            const sessionData = data.session as SessionData;
            const profileData = data.profile as Profile;
            setSession(sessionData);
            setSessionState(sessionData);
            setProfile(profileData);
            await loadProgressData(sessionData.userId);
          } else {
            clearSession();
            setSessionState(null);
            setProfile(null);
            resetUserProgress();
            resetLessonProgress();
          }
        }
      } catch (error) {
        console.error("Error initializing session:", error);
      } finally {
        setIsLoading(false);
      }
    };

    initSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        isLoading,
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
