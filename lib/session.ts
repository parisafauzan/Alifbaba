// Client-side UI session state helper
// NOTE: Authoritative authentication & RBAC/ABAC session is stored in an
// HttpOnly AES-256-GCM encrypted cookie managed exclusively by server APIs.

const SESSION_KEY = "alifbaba_session_ui";

export interface SessionData {
  userId: string;
  username: string;
  role: "student" | "teacher" | "superadmin";
  email: string | null;
  teacherId?: string | null;
  authMethod?: "password" | "oidc";
}

export function getSession(): SessionData | null {
  if (typeof window === "undefined") return null;

  try {
    const session = localStorage.getItem(SESSION_KEY);
    if (!session) return null;
    return JSON.parse(session) as SessionData;
  } catch {
    return null;
  }
}

export function setSession(data: SessionData): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(SESSION_KEY, JSON.stringify(data));
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(SESSION_KEY);
  // Clean up any legacy client-written cookie if present
  document.cookie = `alifbaba_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}
