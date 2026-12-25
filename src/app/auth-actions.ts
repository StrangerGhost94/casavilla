"use server";
import { normalizeLandlordCode } from "@/lib/landlord-code";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, type User } from "@/db";
import { endOtherSessions, homeFor, startSession } from "@/lib/auth";
import { afterSignIn } from "@/lib/open-notification";
import { clientIp } from "@/lib/client-ip";
import { normalizePhone, isEmail, isUgPhone } from "@/lib/format";
import { notify, notifyManagers } from "@/lib/notify";
import { CONNECT_COOKIE, LAST_COOKIE, lastCookie, NEW_COOKIE, readPerson } from "@/lib/google";
import { connectGoogle } from "@/lib/google-account";
import { emailKey } from "@/lib/email-key";
import { userByEmail } from "@/lib/user-email";
import { isUniqueViolation } from "@/lib/validate";
import { audit } from "@/lib/audit";
import { authenticatorOn, checkAuthenticator } from "@/lib/totp";
import { noteSignIn, type SignInMethod } from "@/lib/sign-ins";
import { requestLink } from "@/lib/links";
import { codeMode } from "@/lib/mail";
import { checkCode, issueCode, maskEmail, maskPhone, phoneTicket, readTicket } from "@/lib/otp";
import { allow, clearFailures, lockedFor, noteFailure } from "@/lib/throttle";

/** Sign-up and reset forms move to a "verify" step once a code has been sent. */
export type CodeState = { error?: string; exists?: boolean; step?: "verify" | "choose" | "done"; sentTo?: string; channel?: string | null; testCode?: string; sentAt?: number; ticket?: string; accounts?: { id: number; label: string }[] } | undefined;

/** Compared when no account matches, so a wrong email takes as long to refuse as a wrong password. */
const NO_ACCOUNT = "$2b$10$ZJSx4Nwn6.VRLs8a1dffEuU6HdBwaApev4DWExFWJJA.4yMIHS3HW";

/**
 * They came from Google with an email Google doesn't run itself (Yahoo, a company…) and have now proved this account is
 * theirs, with its password or an emailed code: connect the two, so next time Google opens it.
 */
async function finishConnecting(u: User, how: string) {
  const jar = await cookies();
  const p = await readPerson(jar.get(CONNECT_COOKIE)?.value, "connect");
  if (!p) return;
  jar.delete(CONNECT_COOKIE);
  if (u.email && emailKey(u.email) === emailKey(p.email)) await connectGoogle(u, p.sub, how);
}

/**
 * An office account with an authenticator app also types its code. The password is checked again with the code.
 * Returns what to show next, or how they proved it.
 */
async function appCode(u: User, prev: CodeState, fd: FormData): Promise<CodeState | "authenticator" | "backup"> {
  const ask = { step: "verify", channel: "app" } as const, code = String(fd.get("code") || "").trim(), key = `totp:${u.id}`;
  if (prev?.step !== "verify" || !code) return ask;
  const wait = lockedFor(key, 5);
  if (wait) return { ...ask, error: `Too many wrong codes. Try again in ${wait} minute${wait === 1 ? "" : "s"}.` };
  const how = await checkAuthenticator(u.id, code);
  if (!how) {
    noteFailure(key);
    await noteSignIn({ userId: u.id, event: "wrong_code" });
    return { ...ask, error: "That code didn't work. Wait for the next one and try again." };
  }
  clearFailures(key);
  if (how === "backup") await notify(u.id, "A backup code was used to sign in to your account. If it wasn't you, change your password now.", "/profile?open=password");
  return how;
}

export async function login(prev: CodeState, fd: FormData): Promise<CodeState> {
  const id = String(fd.get("email") || "").trim().toLowerCase();
  const password = String(fd.get("password") || "");
  const key = id.includes("@") ? id : normalizePhone(id);
  const wait = lockedFor(key);
  if (wait) return { error: `Too many wrong passwords. Try again in ${wait} minute${wait === 1 ? "" : "s"}, or use “Forgot password”.` };
  // Guessing one password against many accounts. Generous, because phones on MTN and Airtel share addresses.
  const net = `login-net:${await clientIp()}`;
  if (lockedFor(net, 60)) return { error: "Too many wrong passwords from this network. Try again in a few minutes." };
  // Email, or the phone number. Several accounts can share a phone: the password picks.
  let u = null;
  let whose: number | null = null; // the account a wrong password was for, when it's clear which
  if (id.includes("@")) {
    const found = await userByEmail(id);
    const right = await bcrypt.compare(password, found?.passwordHash ?? NO_ACCOUNT);
    whose = found?.id ?? null;
    if (found && right) u = found;
  } else if (id.replace(/\D/g, "").length >= 9) {
    const sharing = await db.user.findMany({ where: { phone: normalizePhone(id) }, orderBy: { id: "asc" }, take: 5 });
    if (sharing.length === 1) whose = sharing[0].id;
    for (const c of sharing) {
      if (await bcrypt.compare(password, c.passwordHash)) { u = c; break; }
    }
  }
  if (!u) {
    noteFailure(key); noteFailure(net);
    await noteSignIn({ userId: whose, event: lockedFor(key) ? "locked" : "wrong_password", method: "password", tried: id });
    return { error: "Wrong email/phone or password." };
  }
  clearFailures(key);
  if (u.status === "suspended" || u.role === "caretaker") await noteSignIn({ userId: u.id, event: "refused", method: "password" });
  if (u.status === "suspended") return { error: "This account is suspended. Contact CasaVilla." };
  if (u.role === "caretaker") return { error: "Caretaker accounts are no longer used. Contact the CasaVilla office." };
  let how: SignInMethod = "password";
  if (u.role === "manager" && (await authenticatorOn(u.id))) {
    const r = await appCode(u, prev, fd);
    if (typeof r !== "string") return r;
    how = r;
  }
  // Only from the form that says so.
  if (fd.get("connect") === "1") await finishConnecting(u, "signed in with their password");
  await startSession(u, fd.get("remember") === "on", how);
  (await cookies()).set(LAST_COOKIE, "email", lastCookie);
  // Tenants land on the marketplace (their rent and lease are one tap away at the top).
  redirect((await afterSignIn(fd.get("next"), u.id)) || (u.role === "tenant" ? "/" : homeFor(u.role)));
}

const schema = z.object({
  name: z.string().trim().min(2, "Enter your full name"),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  phone: z.string().trim().min(9, "Enter a valid phone number"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(["tenant", "landlord", "provider", "agent"], "Choose who you are: tenant, landlord, service provider or agent"),
  businessName: z.string().trim().optional(),
  area: z.string().trim().optional(),
  landlordCode: z.string().trim().max(20).optional(),
  unitNote: z.string().trim().max(120, "Keep the house / unit description short").optional(),
});

export async function register(prev: CodeState, fd: FormData): Promise<CodeState> {
  // Coming from "Continue with Google": the email is the one Google confirmed (never one typed in), and there's no password to choose.
  const jar = await cookies();
  const google = fd.get("google") === "1" ? await readPerson(jar.get(NEW_COOKIE)?.value) : null;
  if (fd.get("google") === "1" && !google) return { error: "That took too long. Go back and tap “Continue with Google” again." };
  const parsed = schema.safeParse({ ...Object.fromEntries(fd), ...(google ? { email: google.email, password: randomBytes(24).toString("base64url") } : {}) });
  const keep = prev?.step === "verify" ? prev : undefined;
  if (!parsed.success) return { ...keep, error: parsed.error.issues[0].message };
  const d = parsed.data;
  const phone = normalizePhone(d.phone);
  if (!isUgPhone(phone)) return { error: "Enter a valid Ugandan phone number, e.g. 0772 123 456" };
  if (d.role === "provider" && !d.businessName) return { error: "Enter your business name" };
  const linking = d.role === "tenant" && fd.get("existing") === "on";
  if (linking) {
    const code = normalizeLandlordCode(d.landlordCode || "");
    if (code.length < 6) return { error: "Enter your landlord's CasaVilla code, e.g. CV-7K2M9P" };
    if (!(await db.user.findFirst({ where: { landlordCode: code, role: "landlord" }, select: { id: true } }))) return { error: "We couldn't find that landlord code. Check it with the CasaVilla office." };
  }
  if (!allow(`register:${await clientIp()}`, 40, 60)) return { ...keep, error: "Too many sign-ups from this network. Please try again in an hour or contact CasaVilla." };
  // One account per email, and it stays what it was made as. Tapped twice: the first tap made it, so just go in.
  const exists = await userByEmail(d.email);
  const taken = async (u: User | null): Promise<CodeState> => {
    if (!google || !u || u.googleId !== google.sub || u.status === "suspended") return { exists: true, error: "You already have a CasaVilla account with this email. Sign in instead." };
    await startSession(u, true, "google");
    redirect((await afterSignIn(fd.get("next"), u.id)) || (u.role === "tenant" ? "/" : homeFor(u.role)));
  };
  if (exists) return taken(exists);

  // Confirm the email address with a code before the account is created (once email is set up).
  // Google has already done it for the mailboxes it runs itself; for any other it may have checked years ago.
  if (!google?.owned && codeMode() !== "off") {
    const code = String(fd.get("code") || "");
    if (!code || fd.get("intent") === "resend" || !keep) {
      const r = await issueCode(d.email, "signup");
      if (!r.ok) return { ...keep, error: r.error };
      return { step: "verify", sentTo: maskEmail(d.email), channel: r.channel, testCode: r.testCode, sentAt: Date.now() };
    }
    const ok = await checkCode(d.email, "signup", code);
    if (!ok.ok) return { ...keep, error: ok.error };
  }

  let u: User;
  try {
  u = await db.user.create({ data: {
    name: d.name, email: d.email, googleId: google?.sub ?? null, phone, passwordHash: await bcrypt.hash(d.password, 10), role: d.role,
    // Landlords and providers are reviewed by CasaVilla before they appear publicly.
    status: d.role === "tenant" ? "active" : "pending",
    businessName: d.businessName || null, area: d.area || null,
    messageOptIn: fd.get("optIn") !== "off",
  } });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    return taken(await userByEmail(d.email));
  }
  await audit(u.id, "user.signed_up", "user", u.id, `${google ? "With Google" : "With email and password"}${d.role === "tenant" ? "" : ", waiting for approval"}`);
  if (d.role !== "tenant") {
    await notifyManagers(`New ${d.role} sign-up awaiting approval: ${d.businessName || d.name}`, `/manager/people/${u.id}`, undefined, { important: d.role !== "provider" });
  }
  // Existing tenants are connected to their landlord by the landlord's CasaVilla code.
  if (linking) await requestLink(u, d.landlordCode!, d.unitNote || null);
  if (google) jar.delete(NEW_COOKIE);
  jar.set(LAST_COOKIE, google ? "google" : "email", lastCookie);
  await startSession(u, true, "signup");
  redirect((await afterSignIn(fd.get("next"), u.id)) || (u.role === "tenant" ? "/" : homeFor(u.role)));
}

/**
 * Forgot password: email → code by email → new password. Never reveals whether an email has an account
 * before the code is entered.
 */
export async function resetPassword(prev: CodeState, fd: FormData): Promise<CodeState> {
  const email = String(fd.get("email") || "").trim().toLowerCase();
  if (!isEmail(email)) return { error: "Enter the email address on your account" };
  const intent = String(fd.get("intent") || "");
  const find = async () => { const u = await userByEmail(email); return u && u.status !== "suspended" && u.role !== "caretaker" ? u : null; };

  if (!prev?.step || intent === "resend") {
    const u = await find();
    // Same answer either way, so the form can't be used to find out who has an account.
    if (!u) return { step: "verify", sentTo: maskEmail(email), channel: "email", sentAt: Date.now() };
    const r = await issueCode(email, "reset", u.id);
    if (!r.ok) return { ...prev, error: r.error };
    return { step: "verify", sentTo: maskEmail(email), channel: r.channel, testCode: r.testCode, sentAt: Date.now() };
  }

  let ticket = String(fd.get("ticket") || "");
  if (prev.step === "verify") {
    const ok = await checkCode(email, "reset", String(fd.get("code") || ""));
    if (!ok.ok) return { ...prev, error: ok.error };
    ticket = phoneTicket(email);
  }
  if (readTicket(ticket) !== email) return { error: "That took too long — start again." };
  const found = await find();
  if (!found) return { error: "No account uses this email." };
  const password = String(fd.get("password") || "");
  if (password.length < 8) return { step: "choose", ticket, sentTo: prev.sentTo, error: prev.step === "choose" ? "The new password must be at least 8 characters" : undefined };
  const u = await db.user.update({ where: { id: found.id }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  await db.auditLog.create({ data: { actorId: u.id, action: "user.password_reset", entity: "user", entityId: u.id, detail: "by email code" } });
  await endOtherSessions(u.id);
  clearFailures(email);
  await finishConnecting(u, "confirmed their email with a code");
  (await cookies()).set(LAST_COOKIE, "email", lastCookie);
  // An emailed code doesn't stand in for the authenticator app.
  if (u.role === "manager" && (await authenticatorOn(u.id))) redirect("/login?reset=1");
  await startSession(u, true, "reset");
  redirect(homeFor(u.role));
}

/** Sends a code to confirm the phone number on an existing account (from the profile). */
export async function startPhoneCheck(_: CodeState, fd: FormData): Promise<CodeState> {
  const { requireUser } = await import("@/lib/auth");
  const u = await requireUser();
  if (fd.get("code")) {
    const ok = await checkCode(u.phone, "signup", String(fd.get("code")));
    if (!ok.ok) return { step: "verify", sentTo: maskPhone(u.phone), error: ok.error };
    await db.user.update({ where: { id: u.id }, data: { phoneVerifiedAt: new Date() } });
    return { step: "done" };
  }
  const r = await issueCode(u.phone, "signup", u.id);
  if (!r.ok) return { error: r.error };
  return { step: "verify", sentTo: maskPhone(u.phone), channel: r.channel, testCode: r.testCode, sentAt: Date.now() };
}
