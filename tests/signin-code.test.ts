// Emailed codes (a stand-in email service: nothing leaves this computer).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const to = `${randomBytes(5).toString("hex")}@test.invalid`;
const env = process.env as Record<string, string | undefined>;
const old = { key: env.RESEND_API_KEY, from: env.MAIL_FROM }, realFetch = globalThis.fetch;
after(async () => {
  globalThis.fetch = realFetch;
  for (const [k, v] of [["RESEND_API_KEY", old.key], ["MAIL_FROM", old.from]] as const) { if (v === undefined) delete env[k]; else env[k] = v; }
  if (!enabled) return;
  const { db } = await import("../src/db");
  await db.phoneCode.deleteMany({ where: { phone: to } });
  await db.$disconnect();
});

t("an emailed code works once, only for what it was sent for, and a failed email doesn't use up a try", async () => {
  const { issueCode, checkCode } = await import("../src/lib/otp");
  env.RESEND_API_KEY = "test"; env.MAIL_FROM = "CasaVilla <x@test.invalid>";
  let mail = "", up = false;
  globalThis.fetch = (async (_: string, i: { body: string }) => { mail = i.body; return new Response("{}", { status: up ? 200 : 500 }); }) as unknown as typeof fetch;
  for (let i = 0; i < 4; i++) assert.equal((await issueCode(to, "reset")).ok, false);
  up = true;
  assert.equal((await issueCode(to, "reset")).ok, true);
  const code = JSON.parse(mail).subject.slice(0, 6) as string;
  assert.match(code, /^\d{6}$/);
  assert.equal((await checkCode(to, "signup", code)).ok, false, "not for signing up");
  assert.equal((await checkCode(to, "reset", code === "000000" ? "000001" : "000000")).ok, false);
  assert.equal((await checkCode(to, "reset", code)).ok, true);
  assert.equal((await checkCode(to, "reset", code)).ok, false, "used up");
});
