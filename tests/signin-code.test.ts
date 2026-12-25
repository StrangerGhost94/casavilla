// Office accounts type an emailed code after their password (a stand-in email service: nothing leaves this computer).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const to = `${randomBytes(5).toString("hex")}@test.invalid`;
const env = process.env as Record<string, string | undefined>;
const old = { key: env.RESEND_API_KEY, from: env.MAIL_FROM, off: env.OFFICE_SIGNIN_CODE }, realFetch = globalThis.fetch;
after(async () => {
  globalThis.fetch = realFetch;
  for (const [k, v] of [["RESEND_API_KEY", old.key], ["MAIL_FROM", old.from], ["OFFICE_SIGNIN_CODE", old.off]] as const) { if (v === undefined) delete env[k]; else env[k] = v; }
  if (!enabled) return;
  const { db } = await import("../src/db");
  await db.phoneCode.deleteMany({ where: { phone: to } });
  await db.$disconnect();
});

test("the office code is on when email is live, and has one emergency switch", async () => {
  const { officeCodeOn } = await import("../src/lib/mail");
  delete env.RESEND_API_KEY; delete env.MAIL_FROM; delete env.OFFICE_SIGNIN_CODE;
  assert.equal(officeCodeOn(), false, "no email, no code: nobody is locked out");
  env.RESEND_API_KEY = "test"; env.MAIL_FROM = "CasaVilla <x@test.invalid>";
  assert.equal(officeCodeOn(), true);
  env.OFFICE_SIGNIN_CODE = "off";
  assert.equal(officeCodeOn(), false);
  delete env.OFFICE_SIGNIN_CODE;
});

t("a sign-in code works once, only for signing in, and a failed email doesn't use up a try", async () => {
  const { issueCode, checkCode, codeWaiting } = await import("../src/lib/otp");
  env.RESEND_API_KEY = "test"; env.MAIL_FROM = "CasaVilla <x@test.invalid>";
  let mail = "", up = false;
  globalThis.fetch = (async (_: string, i: { body: string }) => { mail = i.body; return new Response("{}", { status: up ? 200 : 500 }); }) as unknown as typeof fetch;
  for (let i = 0; i < 4; i++) assert.equal((await issueCode(to, "signin")).ok, false);
  assert.equal(await codeWaiting(to, "signin"), null, "a code that never left isn't waiting");
  up = true;
  assert.equal((await issueCode(to, "signin")).ok, true);
  assert.ok(await codeWaiting(to, "signin"));
  const code = JSON.parse(mail).subject.slice(0, 6) as string;
  assert.match(code, /^\d{6}$/);
  assert.match(JSON.parse(mail).html, /change your password now/);
  assert.equal((await checkCode(to, "reset", code)).ok, false, "not for resetting a password");
  assert.equal((await checkCode(to, "signin", code === "000000" ? "000001" : "000000")).ok, false);
  assert.equal((await checkCode(to, "signin", code)).ok, true);
  assert.equal((await checkCode(to, "signin", code)).ok, false, "used up");
});
