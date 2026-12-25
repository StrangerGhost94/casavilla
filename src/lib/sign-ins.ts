import "server-only";
import { headers } from "next/headers";
import type { Prisma } from "@prisma/client";
import { db } from "@/db";
import { clientIp } from "./client-ip";
import { kampalaStart } from "./format";
import { maskEmail, maskPhone } from "./otp";
import { IDLE_MINUTES } from "./idle-minutes";
import { deviceName } from "./device";

export type SignInEvent = "in" | "out" | "wrong_password" | "wrong_code" | "locked" | "refused";
export type SignInMethod = "password" | "google" | "signup" | "reset" | "authenticator" | "backup" | "idle";
/** Cleared after this long (the privacy policy says so too). */
export const SIGN_INS_KEPT_DAYS = 365;

export const EVENT_LABEL: Record<SignInEvent, string> = {
  in: "Signed in", out: "Signed out", wrong_password: "Wrong password", wrong_code: "Wrong authenticator code", locked: "Wrong password, now locked for 15 minutes", refused: "Refused",
};
export const METHOD_LABEL: Record<string, string> = {
  password: "with password", google: "with Google", signup: "for the first time (new account)", reset: "after a new password by email code", authenticator: "with password and authenticator app", backup: "with password and a backup code", idle: `automatically, after ${IDLE_MINUTES} minutes unused`, before: "before this record began",
};
export const FAILED: SignInEvent[] = ["wrong_password", "wrong_code", "locked", "refused"];

/** What was typed when no account matched, hidden enough to be safe: people sometimes type their password in the wrong box. */
export function maskTried(typed: string) {
  const s = typed.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return maskEmail(s).slice(0, 80);
  return /^\+?[\d\s-]{9,16}$/.test(s) ? maskPhone(s) : "not an email or phone number";
}

/** Adds a line to the sign-in trail. Never gets in the way of signing in. */
export async function noteSignIn(e: { userId?: number | null; event: SignInEvent; method?: SignInMethod; tried?: string }) {
  try {
    const ip = await clientIp();
    await db.signIn.create({ data: {
      userId: e.userId ?? null, event: e.event, method: e.method ?? null, tried: e.userId || !e.tried ? null : maskTried(e.tried),
      device: deviceName((await headers()).get("user-agent")), ip: ip === "unknown" ? null : ip,
    } });
  } catch (err) {
    console.error("sign-in trail", err);
  }
}

export type SignInFilter = { userId?: number; q?: string; from?: string; to?: string; failed?: boolean; office?: boolean };
export function signInWhere(f: SignInFilter): Prisma.SignInWhereInput {
  const and: Prisma.SignInWhereInput[] = [...between(f)];
  if (f.userId) and.push({ userId: f.userId });
  if (f.failed) and.push({ event: { in: FAILED } });
  if (f.office) and.push({ user: { role: "manager" } });
  if (f.q) {
    const q = { contains: f.q, mode: "insensitive" as const };
    and.push({ OR: [{ user: { OR: [{ name: q }, { businessName: q }, { email: q }, { phone: q }] } }, { device: q }, { ip: q }] });
  }
  return { AND: and };
}

export type SignUpFilter = { q?: string; from?: string; to?: string; role?: string };
export const SIGNUP_ROLES = ["tenant", "landlord", "provider", "agent", "manager"] as const;
export function signUpWhere(f: SignUpFilter): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [...between(f), { role: { not: "caretaker" } }];
  const role = SIGNUP_ROLES.find((r) => r === f.role);
  if (role) and.push({ role });
  if (f.q) {
    const q = { contains: f.q, mode: "insensitive" as const };
    and.push({ OR: [{ name: q }, { businessName: q }, { email: q }, { phone: q }] });
  }
  return { AND: and };
}

/** Whole Kampala days. */
function between(f: { from?: string; to?: string }) {
  return [
    ...(f.from ? [{ createdAt: { gte: kampalaStart(f.from) } }] : []),
    ...(f.to ? [{ createdAt: { lt: new Date(kampalaStart(f.to).getTime() + 86_400_000) } }] : []),
  ];
}

/** Accounts with several failed tries in the last day: worth a call. */
export async function watchList() {
  const rows = await db.signIn.groupBy({ by: ["userId"], where: { userId: { not: null }, event: { in: ["wrong_password", "wrong_code", "locked"] }, createdAt: { gte: new Date(Date.now() - 86_400_000) } }, _count: { _all: true }, having: { userId: { _count: { gte: 5 } } } });
  const users = await db.user.findMany({ where: { id: { in: rows.map((r) => r.userId!) } }, select: { id: true, name: true } });
  return users.map((u) => ({ ...u, tries: rows.find((r) => r.userId === u.id)!._count._all })).sort((a, b) => b.tries - a.tries).slice(0, 10);
}

/** How each account was made, from its audit entry (accounts from before these entries have none). */
export async function signUpHow(ids: number[]) {
  const rows = await db.auditLog.findMany({ where: { entity: "user", entityId: { in: ids }, action: { in: ["user.signed_up", "user.staff_created"] } }, select: { entityId: true, action: true, detail: true } });
  return new Map(rows.map((r) => [r.entityId!, r.action === "user.staff_created" ? "Added by a super admin" : r.detail ?? ""]));
}
