// Office accounts: signed out when unused, and an optional authenticator app.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { isIdle, signSeen } from "../src/lib/idle";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const people: number[] = [];
after(async () => { if (enabled) { const { db } = await import("../src/db"); await db.user.deleteMany({ where: { id: { in: people } } }); await db.$disconnect(); } });

test("an unused office session ends; one in use, or anyone else's, doesn't", async () => {
  const now = Date.now(), min = 60_000, at = (m: number) => Math.floor((now - m * min) / 1000);
  const office = { uid: 7, role: "manager" as const, issuedAt: at(60) };
  assert.equal(await isIdle(office, undefined, now), true, "signed in an hour ago and nothing since");
  assert.equal(await isIdle({ ...office, issuedAt: at(5) }, undefined, now), false, "just signed in");
  assert.equal(await isIdle(office, await signSeen(7, now - 9 * min), now), false, "used nine minutes ago");
  assert.equal(await isIdle(office, await signSeen(7, now - 13 * min), now), true);
  assert.equal(await isIdle(office, await signSeen(8, now), now), true, "someone else's use doesn't count");
  assert.equal(await isIdle(office, "made-up", now), true);
  assert.equal(await isIdle({ ...office, role: "tenant" }, undefined, now), false, "tenants stay signed in");
});

test("codes match the published examples for authenticator apps", async () => {
  const { codeAt, base32 } = await import("../src/lib/totp");
  const secret = Buffer.from("12345678901234567890"); // RFC 6238, appendix B (last six digits)
  for (const [sec, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [2000000000, "279037"]] as const) assert.equal(codeAt(secret, Math.floor(sec / 30)), code);
  assert.equal(base32(secret), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
});

t("an authenticator is off until proved, each code works once, and the secret isn't readable", async () => {
  const { db } = await import("../src/db");
  const { authenticatorOn, beginAuthenticator, checkAuthenticator, codeAt, confirmAuthenticator, stepNow } = await import("../src/lib/totp");
  const u = await db.user.create({ data: { name: "Auth Test", email: `${randomBytes(5).toString("hex")}@test.invalid`, phone: "+256700000000", passwordHash: "x", role: "manager" } });
  people.push(u.id);
  const { typed } = await beginAuthenticator(u.id, u.email!);
  const bits = [...typed].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  assert.ok(!(await db.authenticator.findUniqueOrThrow({ where: { userId: u.id } })).secret.includes(typed));
  assert.equal(await authenticatorOn(u.id), false);
  const now = stepNow(), wrong = ["000000", "000001", "000002", "000003"].find((c) => ![-1, 0, 1, 2].some((d) => codeAt(secret, now + d) === c))!;
  assert.equal(await confirmAuthenticator(u.id, wrong), null);
  assert.equal(await checkAuthenticator(u.id, codeAt(secret, now)), null, "not usable before it is on");
  const codes = await confirmAuthenticator(u.id, codeAt(secret, now));
  assert.equal(codes?.length, 10);
  assert.equal(await authenticatorOn(u.id), true);
  await assert.rejects(beginAuthenticator(u.id, u.email!), "can't be swapped while on");
  assert.equal(await checkAuthenticator(u.id, codeAt(secret, now)), null, "the same code again");
  assert.equal(await checkAuthenticator(u.id, codeAt(secret, now + 1)), "authenticator");
  assert.equal(await checkAuthenticator(u.id, codeAt(secret, now + 1)), null);
  const both = await Promise.all([checkAuthenticator(u.id, codes![0].toLowerCase()), checkAuthenticator(u.id, codes![0])]);
  assert.deepEqual(both.filter(Boolean), ["backup"], "a backup code opens it once, even when sent twice at the same moment");
});
