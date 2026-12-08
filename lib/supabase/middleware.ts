import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  unsealSessionToken,
} from "@/lib/security/session-token";
import { ROUTE_PERMISSIONS } from "@/lib/security/rbac";
import { authorizeAccess } from "@/lib/security/policy";

export async function updateSession(request: NextRequest) {
  const response = NextResponse.next({ request });
  const pathname = request.nextUrl.pathname;

  // Decrypt & verify AES-256-GCM HttpOnly session cookie (Edge-compatible)
  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await unsealSessionToken(sessionToken);

  // Match protected routes from centralized RBAC route policy
  const matchedRoute = ROUTE_PERMISSIONS.find((r) =>
    pathname.startsWith(r.prefix)
  );

  // 1. Unauthenticated access to protected routes -> redirect to /login
  if (matchedRoute && !session) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirect", pathname);
    const redirectRes = NextResponse.redirect(url);
    if (sessionToken) {
      // Clear invalid/tampered/expired session cookie
      redirectRes.cookies.delete(SESSION_COOKIE_NAME);
    }
    return redirectRes;
  }

  // 2. Authenticated user accessing /login or /register -> redirect by role
  if (session && (pathname === "/login" || pathname === "/register")) {
    const url = request.nextUrl.clone();
    if (session.role === "superadmin") {
      url.pathname = "/admin";
    } else if (session.role === "teacher") {
      url.pathname = "/dashboard";
    } else {
      url.pathname = "/learn";
    }
    return NextResponse.redirect(url);
  }

  // 3. Enforce RBAC + ABAC policy on matched route
  if (matchedRoute && session) {
    const authz = authorizeAccess(
      session,
      matchedRoute.permission,
      { type: "route", ownerId: session.userId },
      { method: request.method }
    );

    if (!authz.allowed) {
      const url = request.nextUrl.clone();
      if (!session.isActive) {
        url.pathname = "/login";
      } else if (session.role === "superadmin") {
        url.pathname = "/admin";
      } else if (session.role === "teacher") {
        url.pathname = "/dashboard";
      } else {
        url.pathname = "/learn";
      }
      return NextResponse.redirect(url);
    }
  }

  return response;
}
