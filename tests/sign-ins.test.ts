// The sign-in trail and the list of new accounts.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { deviceName } from "../src/lib/device";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => ({ ...(await import("../src/lib/sign-ins")), ...(await import("../src/db")) });
const people: number[] = [];
after(async () => { if (enabled) { const { db } = await load(); await db.user.deleteMany({ where: { id: { in: people } } }); await db.$disconnect(); } });
const mk = async (o: object = {}) => {
  const { db } = await load();
  const u = await db.user.create({ data: { name: `Trail ${randomBytes(4).toString("hex")}`, email: `${randomBytes(5).toString("hex")}@test.invalid`, phone: "+256700000000", passwordHash: "x", role: "tenant", ...o } });
  people.push(u.id);
  return u;
};

test("devices read as people would say them", () => {
  assert.equal(deviceName("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"), "Android phone · Chrome");
  assert.equal(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"), "iPhone · Safari");
  assert.equal(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"), "Windows computer · Edge");
  assert.equal(deviceName(null), null);
});

t("what was typed is never kept in full, least of all a password in the wrong box", async () => {
  const { maskTried } = await load();
  assert.ok(!maskTried("grace.nakato@gmail.com").includes("grace"));
  assert.ok(!maskTried("0772 123 456").includes("123"));
  assert.equal(maskTried("MySecretPass1"), "not an email or phone number");
});

t("the trail finds one person, failed tries and office accounts, and flags repeated failures", async () => {
  const { db, signInWhere, watchList } = await load();
  const a = await mk(), boss = await mk({ role: "manager" });
  await db.signIn.createMany({ data: [
    { userId: a.id, event: "in", method: "google", ip: "10.9.8.7", device: "iPhone · Safari" }, { userId: a.id, event: "out" },
    ...Array.from({ length: 5 }, () => ({ userId: a.id, event: "wrong_password" })), { userId: boss.id, event: "wrong_code" },
  ] });
  const n = (f: Parameters<typeof signInWhere>[0]) => db.signIn.count({ where: signInWhere(f) });
  assert.equal(await n({ userId: a.id }), 7);
  assert.equal(await n({ userId: a.id, failed: true }), 5);
  assert.equal(await n({ q: boss.name, office: true }), 1);
  assert.equal(await n({ q: a.name, office: true }), 0);
  assert.equal(await n({ userId: a.id, to: "2020-01-01" }), 0);
  const w = await watchList();
  assert.equal(w.find((x) => x.id === a.id)?.tries, 5);
  assert.ok(!w.some((x) => x.id === boss.id));
});

t("new accounts can be listed by kind and say how they were made", async () => {
  const { db, signUpWhere, signUpHow } = await load();
  const a = await mk({ role: "agent", status: "pending" });
  await db.auditLog.create({ data: { actorId: a.id, action: "user.signed_up", entity: "user", entityId: a.id, detail: "With Google, waiting for approval" } });
  assert.deepEqual((await db.user.findMany({ where: signUpWhere({ q: a.name, role: "agent" }) })).map((u) => u.id), [a.id]);
  assert.equal(await db.user.count({ where: signUpWhere({ q: a.name, role: "tenant" }) }), 0);
  assert.equal((await signUpHow([a.id])).get(a.id), "With Google, waiting for approval");
});

t("deleting an account takes its sign-in trail with it", async () => {
  const { db } = await load();
  const { eraseAccount } = await import("../src/lib/account-deletion");
  const a = await mk();
  await db.signIn.create({ data: { userId: a.id, event: "in", ip: "10.0.0.1" } });
  await eraseAccount(a.id, a.id, "self");
  assert.equal(await db.signIn.count({ where: { userId: a.id } }), 0);
});
