import "server-only";
import { cache } from "react";
import { START_COOKIE, startFor } from "@/lib/start";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, type Role, type User } from "@/db";
import { noteSignIn, type SignInMethod } from "./sign-ins";
import { isIdle, SEEN_COOKIE } from "./idle";
import { SESSION_COOKIE, signSession, verifySession } from "./session";

/** Who is signed in. Looked up once per page, however many parts of it ask. */
export const getUser = cache(async (): Promise<User | null> => {
  const store = await cookies();
  const s = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!s) return null;
  // Office accounts left unused are signed out (the page does it on time; this holds even if the app was closed).
  if (await isIdle(s, store.get(SEEN_COOKIE)?.value)) return null;
  const u = await db.user.findUnique({ where: { id: s.uid } });
  // Caretaker accounts were retired: the CasaVilla office does the on-site work, so they can no longer sign in.
  if (!u || u.status === "suspended" || u.role === "caretaker") return null;
  // Signed in before the password changed (or before "sign out other devices"): no longer valid.
  if (u.sessionsValidFrom && s.issuedAt * 1000 < u.sessionsValidFrom.getTime()) return null;
  return u;
});

export async function requireUser(...roles: Role[]): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (roles.length && !roles.includes(u.role)) redirect(homeFor(u.role));
  // New office accounts set their own password and accept the office rules before anything else.
  if (u.role === "manager" && (u.mustChangePassword || !u.rulesAcceptedAt)) redirect("/onboarding");
  return u;
}

/** Office accounts with full control: staff accounts, landlord approval and commission, waiving charges, system tools. */
export async function requireSuperAdmin(): Promise<User> {
  const u = await requireUser("manager");
  if (!u.superAdmin) redirect("/manager");
  return u;
}

/** `how` is set when someone is really signing in (it goes in the sign-in trail), not when a session is only renewed. */
export async function startSession(u: User, remember = true, how?: SignInMethod) {
  if (how) await noteSignIn({ userId: u.id, event: "in", method: how });
  await db.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } }).catch(() => null);
  const token = await signSession({ uid: u.id, role: u.role });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", ...(remember ? { maxAge: 60 * 60 * 24 * 30 } : {}),
  });
  // The installed app opens on their dashboard from now on (app/app/route.ts).
  const start = startFor(u.role);
  if (start) store.set(START_COOKIE, start, { sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  else store.delete(START_COOKIE);
}

/**
 * Signs this person out everywhere: after a password change or reset, or when they ask. Follow it with startSession
 * to keep the device in their hand signed in. Whole seconds, because that is how sessions record their time.
 */
export async function endOtherSessions(userId: number) {
  await db.user.update({ where: { id: userId }, data: { sessionsValidFrom: new Date(Math.floor(Date.now() / 1000) * 1000) } });
}

export async function endSession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE); store.delete(START_COOKIE);
}

export function homeFor(role: Role) {
  return { tenant: "/tenant", landlord: "/landlord", provider: "/provider", manager: "/manager", caretaker: "/", agent: "/agent" }[role];
}
