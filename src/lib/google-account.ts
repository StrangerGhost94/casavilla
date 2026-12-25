import "server-only";
import { db, type User } from "@/db";
import type { GooglePerson } from "./google";

export type GoogleMatch = { user: User } | { error: "suspended" | "caretaker" | "office" | "password" } | { isNew: true };

/** Which CasaVilla account a Google account opens. The first time, it's matched by email and then remembered by Google's own id. */
export async function matchGoogle(p: GooglePerson & { owned: boolean }): Promise<GoogleMatch> {
  const linked = await db.user.findUnique({ where: { googleId: p.sub } });
  const u = linked ?? (await db.user.findUnique({ where: { email: p.email } }));
  if (!u) return { isNew: true };
  if (u.status === "suspended") return { error: "suspended" };
  if (u.role === "caretaker") return { error: "caretaker" };
  // Office accounts need a password and an emailed code, and Google would skip both.
  if (u.role === "manager") return { error: "office" };
  if (linked) return { user: linked };
  if (!p.owned || u.googleId) return { error: "password" };
  const user = await db.user.update({ where: { id: u.id }, data: { googleId: p.sub } });
  await db.auditLog.create({ data: { actorId: u.id, action: "user.google_linked", entity: "user", entityId: u.id, detail: "first sign-in with Google" } });
  return { user };
}
