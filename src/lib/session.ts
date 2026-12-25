import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "cv_session";
/** True when AUTH_SECRET is long enough to be safe. /api/health reports it, so a deploy without it never goes live. */
export const secretIsStrong = () => (process.env.AUTH_SECRET ?? "").length >= 32;
/**
 * Signs sessions and codes. The fallback is for development only: anyone can read it here, so on the live site a
 * missing secret stops sign-in instead of letting strangers make their own sessions.
 */
export function authSecret(): string {
  if (secretIsStrong()) return process.env.AUTH_SECRET!;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET must be set to at least 32 characters");
  return process.env.AUTH_SECRET || "dev-secret-change-me-dev-secret-change-me";
}
const secret = () => new TextEncoder().encode(authSecret());

export type SessionPayload = { uid: number; role: "tenant" | "landlord" | "provider" | "manager" | "caretaker" | "agent" };

export async function signSession(p: SessionPayload) {
  return new SignJWT(p).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("30d").sign(secret());
}

export async function verifySession(token?: string): Promise<(SessionPayload & { issuedAt: number }) | null> {
  if (!token) return null;
  const key = secret();
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    // Other cookies are signed with the same secret: only one that names an account is a session.
    if (payload.aud || !Number.isInteger(payload.uid)) return null;
    return { uid: Number(payload.uid), role: payload.role as SessionPayload["role"], issuedAt: Number(payload.iat ?? 0) };
  } catch {
    return null;
  }
}
