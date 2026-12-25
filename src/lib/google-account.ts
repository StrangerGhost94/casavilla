import "server-only";
import { db, type User } from "@/db";
import { notify } from "./notify";
import { isUniqueViolation } from "./validate";
import { userByEmail } from "./user-email";
import type { GooglePerson } from "./google";

export type GoogleMatch = { user: User } | { error: "suspended" | "caretaker" | "office" | "connect" | "other"; refused?: number } | { isNew: true };

/** Remembers Google's own id for this account. False when that Google account already opens another CasaVilla account. */
export async function connectGoogle(u: Pick<User, "id" | "role">, sub: string, how: string): Promise<boolean> {
  // Office accounts need a password and an emailed code, and Google would skip both.
  if (u.role === "manager" || u.role === "caretaker") return false;
  try {
    const { count } = await db.user.updateMany({ where: { id: u.id, googleId: null }, data: { googleId: sub } });
    if (!count) return !!(await db.user.findFirst({ where: { id: u.id, googleId: sub }, select: { id: true } }));
  } catch (e) {
    if (isUniqueViolation(e)) return false;
    throw e;
  }
  await db.auditLog.create({ data: { actorId: u.id, action: "user.google_linked", entity: "user", entityId: u.id, detail: how } });
  await notify(u.id, "Google is now connected to your account, so you can sign in with one tap. Not you? Change your password and tell CasaVilla.", "/profile?open=google");
  return true;
}

/**
 * Which CasaVilla account a Google account opens: always the one they already have, whatever they chose on the sign-up form.
 * The first time, it's matched by email and then remembered by Google's own id.
 */
export async function matchGoogle(p: GooglePerson): Promise<GoogleMatch> {
  const linked = await db.user.findUnique({ where: { googleId: p.sub } });
  const u = linked ?? (await userByEmail(p.email));
  if (!u) return { isNew: true };
  if (u.status === "suspended") return { error: "suspended", refused: u.id };
  if (u.role === "caretaker") return { error: "caretaker", refused: u.id };
  if (u.role === "manager") return { error: "office", refused: u.id };
  if (linked) return { user: linked };
  if (u.googleId) return { error: "other" };
  // Google doesn't run this mailbox, so they prove the account is theirs once, with its password or an emailed code.
  if (!p.owned) return { error: "connect" };
  if (!(await connectGoogle(u, p.sub, "first sign-in with Google"))) return { error: "other" };
  return { user: u };
}
