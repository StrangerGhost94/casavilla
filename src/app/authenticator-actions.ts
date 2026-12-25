"use server";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, type User } from "@/db";
import { requireSuperAdmin, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { fail } from "@/lib/flash";
import { notify } from "@/lib/notify";
import { requireSignature } from "@/lib/signature";
import { clearFailures, lockedFor, noteFailure } from "@/lib/throttle";
import { authenticatorOn, beginAuthenticator, checkAuthenticator, confirmAuthenticator } from "@/lib/totp";
import { id } from "@/lib/validate";

export type SetupState = { error?: string; qr?: string; uri?: string; typed?: string; codes?: string[] } | undefined;

const WAIT = "Too many wrong tries. Try again in 15 minutes.";
async function wrongPassword(u: User, fd: FormData) {
  const key = `password:${u.id}`;
  if (lockedFor(key)) return WAIT;
  if (!(await bcrypt.compare(String(fd.get("password") || ""), u.passwordHash))) { noteFailure(key); return "Your password is wrong"; }
  clearFailures(key);
  return null;
}

/** Password first, then the square to scan, then a code from the app to finish. */
export async function setUpAuthenticator(prev: SetupState, fd: FormData): Promise<SetupState> {
  const u = await requireUser("manager");
  if (await authenticatorOn(u.id)) return { error: "An authenticator app is already on for this account" };
  if (!prev?.qr) {
    const bad = await wrongPassword(u, fd);
    if (bad) return { error: bad };
    const { typed, uri } = await beginAuthenticator(u.id, u.email!);
    return { typed, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 360 }) };
  }
  const key = `totp:${u.id}`;
  if (lockedFor(key, 5)) return { ...prev, error: WAIT };
  const codes = await confirmAuthenticator(u.id, String(fd.get("code") || ""));
  if (!codes) { noteFailure(key); return { ...prev, error: "That code didn't match. Wait for the next one and try again. If it keeps failing, set your phone's clock to automatic." }; }
  clearFailures(key);
  await audit(u.id, "user.authenticator_added", "user", u.id);
  return { codes };
}

/** Your own: password and a code. */
export async function turnOffAuthenticator(fd: FormData) {
  const u = await requireUser("manager");
  const bad = await wrongPassword(u, fd);
  if (bad) return fail(bad);
  const key = `totp:${u.id}`;
  if (lockedFor(key, 5)) return fail(WAIT);
  if (!(await checkAuthenticator(u.id, String(fd.get("code") || "")))) { noteFailure(key); return fail("That code didn't match. Wait for the next one and try again"); }
  clearFailures(key);
  await db.authenticator.deleteMany({ where: { userId: u.id } });
  await audit(u.id, "user.authenticator_removed", "user", u.id, "from profile");
  redirect(`/profile?done=${encodeURIComponent("Authenticator app turned off.")}`);
}

/** Someone in the office lost their phone and their backup codes: a super admin turns it off, signed. */
export async function resetAuthenticator(fd: FormData) {
  const me = await requireSuperAdmin();
  const uid = id(fd);
  if (uid === me.id) return fail("Turn off your own in your Profile");
  const reason = await requireSignature(fd, me);
  const r = await db.authenticator.deleteMany({ where: { userId: uid, onAt: { not: null } } });
  if (!r.count) return fail("They don't have an authenticator app on");
  await audit(me.id, "user.authenticator_removed", "user", uid, "by a super admin", db, { reason, signed: true });
  await notify(uid, `${me.name} turned off the authenticator app on your account. If you didn't ask for this, tell a super admin.`, "/profile?open=authenticator");
  revalidatePath("/", "layout");
}
