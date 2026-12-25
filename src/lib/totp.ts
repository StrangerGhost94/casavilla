import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "crypto";
import { db } from "@/db";
import { authSecret } from "./session";

/** Codes from an authenticator app (RFC 6238: 6 digits, every 30 seconds). Optional, for office accounts. */
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", STEP = 30_000;
export function base32(b: Buffer) {
  let bits = "", out = "";
  for (const x of b) bits += x.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += ABC[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
}
export function codeAt(secret: Buffer, step: number) {
  const n = Buffer.alloc(8);
  n.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", secret).update(n).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export const stepNow = (now = Date.now()) => Math.floor(now / STEP);

// The shared secret is locked with AUTH_SECRET, so a copy of the database alone can't make codes.
const key = () => Buffer.from(hkdfSync("sha256", authSecret(), "", "casavilla-authenticator", 32));
function lock(b: Buffer) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv);
  return Buffer.concat([iv, c.update(b), c.final(), c.getAuthTag()]).toString("base64");
}
function unlock(s: string): Buffer | null {
  try {
    const b = Buffer.from(s, "base64"), d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]);
  } catch {
    return null;
  }
}
const backupHash = (c: string) => createHash("sha256").update(`cv-backup|${c}`).digest("hex");

export const authenticatorOn = async (userId: number) => !!(await db.authenticator.findUnique({ where: { userId }, select: { onAt: true } }))?.onAt;

/** Starts (or restarts) setting one up. Nothing changes at sign-in until a code from the app proves it works. */
export async function beginAuthenticator(userId: number, email: string) {
  const secret = randomBytes(20), row = { secret: lock(secret), lastStep: 0, backup: [] };
  const r = await db.authenticator.updateMany({ where: { userId, onAt: null }, data: row });
  if (!r.count) await db.authenticator.create({ data: { userId, ...row } }); // fails if one is already on
  const typed = base32(secret);
  return { typed, uri: `otpauth://totp/${encodeURIComponent(`CasaVilla:${email}`)}?secret=${typed}&issuer=CasaVilla` };
}

/** The first right code turns it on. Returns ten backup codes, shown once and kept only scrambled. */
export async function confirmAuthenticator(userId: number, code: string): Promise<string[] | null> {
  const step = await matching(userId, code, false);
  if (!step) return null;
  const codes = Array.from({ length: 10 }, () => base32(randomBytes(8)).slice(0, 12));
  const r = await db.authenticator.updateMany({ where: { userId, onAt: null }, data: { onAt: new Date(), lastStep: step, backup: codes.map(backupHash) } });
  return r.count ? codes.map((c) => c.match(/.{4}/g)!.join("-")) : null;
}

async function matching(userId: number, raw: string, on: boolean): Promise<number | null> {
  const code = raw.replace(/\s/g, "");
  const a = await db.authenticator.findUnique({ where: { userId } });
  if (!a || !!a.onAt !== on || !/^\d{6}$/.test(code)) return null;
  const secret = unlock(a.secret), now = stepNow();
  if (!secret) return null;
  // One step either side, for phones whose clock is a little off. Never one already used.
  return [now, now - 1, now + 1].find((s) => s > a.lastStep && timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code))) ?? null;
}

/** Checks a code at sign-in: from the app, or one of the backup codes. Each works once. */
export async function checkAuthenticator(userId: number, raw: string): Promise<"authenticator" | "backup" | null> {
  const step = await matching(userId, raw, true);
  if (step) return (await db.authenticator.updateMany({ where: { userId, onAt: { not: null }, lastStep: { lt: step } }, data: { lastStep: step } })).count ? "authenticator" : null;
  const typed = raw.toUpperCase().replace(/[^A-Z2-7]/g, "");
  if (typed.length !== 12) return null;
  const h = backupHash(typed), a = await db.authenticator.findUnique({ where: { userId }, select: { onAt: true, backup: true } });
  if (!a?.onAt || !a.backup.includes(h)) return null;
  const used = await db.authenticator.updateMany({ where: { userId, backup: { has: h } }, data: { backup: a.backup.filter((x) => x !== h) } });
  return used.count ? "backup" : null;
}
