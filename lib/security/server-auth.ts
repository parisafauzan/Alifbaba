import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  unsealSessionToken,
  type EncryptedSessionPayload,
} from "./session-token";

export async function getServerSession(
  request?: NextRequest
): Promise<EncryptedSessionPayload | null> {
  if (request) {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    return await unsealSessionToken(token);
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return await unsealSessionToken(token);
}
