// Moving-out notices (rent stops after the agreed month, reminders, "Free from" on the marketplace), building notices
// and the "no photos" list.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => {
  const [{ db }, billing, q, h, n, f, leaving] = await Promise.all([import("../src/db"), import("../src/lib/billing"), import("../src/lib/queries"), import("../src/lib/housekeeping"), import("../src/lib/building-notices"), import("../src/lib/format"), import("../src/lib/leaving")]);
  return { db, billing, q, h, n, f, leaving };
};
const people: number[] = [], places: number[] = [];
const DAY = 86_400_000;
const mk = async (role: "landlord" | "tenant" | "agent" | "manager", more = {}) => {
  const { db } = await load();
  const u = await db.user.create({ data: { name: `Test ${role}`, email: `${randomBytes(6).toString("hex")}@test.invalid`, phone: `+25671${1000000 + Math.floor(Math.random() * 8999999)}`, passwordHash: "x", role, status: "active", ...more } });
  people.push(u.id);
  return u;
};
const place = async (units = 1, landlordId?: number) => {
  const { db } = await load();
  const p = await db.property.create({ data: { landlordId: landlordId ?? (await mk("landlord")).id, name: `Court ${randomBytes(4).toString("hex")}`, type: "Apartments", location: "Test" } });
  places.push(p.id);
  const made = [];
  for (let i = 1; i <= units; i++) made.push(await db.unit.create({ data: { propertyId: p.id, label: `Apt ${i}`, rent: 500_000, listed: true } }));
  return { p, units: made };
};
const day = async (n: number) => { const { f } = await load(); return new Date(Date.parse(`${f.kampalaToday()}T00:00:00Z`) + n * DAY); };
/** A tenant living in the unit since 100 days ago; let long enough ago that the home has left the marketplace. */
const letTo = async (unit: { id: number }, landlordId: number, more = {}, tenant = {}) => {
  const { db } = await load();
  const who = await mk("tenant", tenant);
  await db.unit.update({ where: { id: unit.id }, data: { status: "occupied", listed: false } });
  return db.lease.create({ data: { unitId: unit.id, tenantId: who.id, landlordId, startDate: await day(-100), endDate: await day(200), rent: 500_000, dueDay: 1, createdAt: await day(-100), ...more } });
};
const told = async (userId: number) => (await (await load()).db.notification.findMany({ where: { userId }, select: { message: true } })).map((x) => x.message);

after(async () => {
  if (!enabled) return;
  const { db } = await load();
  const mine = { in: people };
  await db.charge.deleteMany({ where: { lease: { tenantId: mine } } });
  await db.lease.deleteMany({ where: { tenantId: mine } });
  await db.property.deleteMany({ where: { id: { in: places } } });
  await db.notification.deleteMany({ where: { userId: mine } });
  await db.user.deleteMany({ where: { id: mine } });
  await db.$disconnect();
});

t("no rent is raised for months after the agreed day, and it starts again if they stay past it", async () => {
  const { db, billing, f } = await load();
  const { p, units } = await place(2);
  // Due on the 1st: in a month's last week, next month's rent is already raised for someone who is staying.
  const today = f.kampalaToday();
  const plain = await letTo(units[0], p.landlordId, {}), going = await letTo(units[1], p.landlordId, { leavingOn: await day(0), leavingAskedAt: new Date(), leavingOkAt: new Date() });
  const months = async (l: { id: number }) => { await billing.ensureCharges(await db.lease.findUniqueOrThrow({ where: { id: l.id } })); return (await db.charge.findMany({ where: { leaseId: l.id, kind: "rent" }, orderBy: { period: "asc" } })).map((c) => c.period); };
  const a = await months(plain), b = await months(going);
  assert.ok(b.every((m) => m <= today.slice(0, 7)), "nothing after the month they leave");
  assert.deepEqual(b, a.filter((m) => m <= today.slice(0, 7)), "every month up to it is still owed");
  await db.lease.update({ where: { id: going.id }, data: { leavingOn: await day(-1) } });
  assert.deepEqual(await months(going), a, "still there after the day: rent carries on");
  await db.lease.update({ where: { id: plain.id }, data: { leavingOn: await day(0) } });
  assert.deepEqual(await months(plain), a, "a day nobody confirmed changes nothing");
});

t("a week before, the tenant and office are reminded; the day after, the office is asked to settle; each once", async () => {
  const { h } = await load();
  const boss = await mk("manager"), { p, units } = await place(3);
  const ok = { leavingAskedAt: new Date(), leavingOkAt: new Date() };
  const soon = await letTo(units[0], p.landlordId, { ...ok, leavingOn: await day(5) }), past = await letTo(units[1], p.landlordId, { ...ok, leavingOn: await day(-1) });
  const asked = await letTo(units[2], p.landlordId, { leavingAskedAt: new Date(), leavingOn: await day(5) });
  await h.leavingReminders(); await h.leavingReminders();
  assert.equal((await told(soon.tenantId)).filter((m) => m.includes("moving out")).length, 1);
  assert.equal((await told(past.tenantId)).length, 0);
  assert.equal((await told(asked.tenantId)).length, 0, "not confirmed yet: no reminder");
  const office = (await told(boss.id)).filter((m) => m.includes(p.name));
  assert.equal(office.length, 2);
  assert.ok(office.some((m) => m.includes("Plan the move-out inspection")) && office.some((m) => m.includes("End the lease and settle")));
});

t("a home being moved out of is shown as free from that day only when confirmed, chosen and still ahead", async () => {
  const { db, q, f } = await load();
  const { p, units } = await place(1), on = await day(20);
  const l = await letTo(units[0], p.landlordId, { leavingOn: on, leavingAskedAt: new Date(), leavingShown: true });
  const seen = async (withLet = true) => (await q.listedUnits({ q: p.name, withLet }))[0];
  assert.equal(await seen(), undefined, "not confirmed");
  await db.lease.update({ where: { id: l.id }, data: { leavingOkAt: new Date() } });
  const card = await seen();
  assert.equal(card?.id, units[0].id);
  assert.equal(f.ymd(card!.freeFrom!), f.ymd(on));
  assert.equal(card!.same, 0, "it isn't counted as available");
  assert.equal((await q.countHomes({ q: p.name })).homes, 0);
  assert.equal(await seen(false), undefined, "only on the marketplace pages that show let homes");
  await db.lease.update({ where: { id: l.id }, data: { leavingShown: false } });
  assert.equal(await seen(), undefined, "the office chose not to show it");
  await db.lease.update({ where: { id: l.id }, data: { leavingShown: true, leavingOn: await day(-1) } });
  assert.equal(await seen(), undefined, "the day has passed");
});

t("the office's lists: days to confirm, and days that passed without settling", async () => {
  const { db, leaving } = await load();
  const { p, units } = await place(3), at = new Date();
  const a = await letTo(units[0], p.landlordId, { leavingOn: await day(9), leavingAskedAt: at });
  const b = await letTo(units[1], p.landlordId, { leavingOn: await day(-1), leavingAskedAt: at, leavingOkAt: at });
  const c = await letTo(units[2], p.landlordId, { leavingOn: await day(0), leavingAskedAt: at, leavingOkAt: at });
  const ids = { id: { in: [a.id, b.id, c.id] } };
  const got = async (where: object) => (await db.lease.findMany({ where: { AND: [ids, where] }, select: { id: true } })).map((x) => x.id);
  assert.deepEqual(await got(leaving.leavingToConfirm()), [a.id]);
  assert.deepEqual(await got(leaving.leavingToSettle()), [b.id], "on the day itself it isn't late");
  const { kampalaToday, ymd } = await import("../src/lib/format");
  assert.equal(leaving.leavingDayProblem(kampalaToday()), null);
  assert.ok(leaving.leavingDayProblem(ymd(await day(-1))) && leaving.leavingDayProblem(ymd(await day(400))));
});

t("a building notice reaches the building's current tenants once, and nobody else", async () => {
  const { db, n } = await load();
  const boss = await mk("manager"), here = await place(3), other = await place(1);
  const a = await letTo(here.units[0], here.p.landlordId), b = await letTo(here.units[1], here.p.landlordId);
  const gone = await letTo(here.units[2], here.p.landlordId, { status: "ended", endedAt: new Date() }), next = await letTo(other.units[0], other.p.landlordId);
  const formKey = randomUUID(), send = () => n.sendNotice({ propertyId: here.p.id, message: "Water will be off on Saturday", email: false, formKey, byId: boss.id });
  const both = await Promise.all([send(), send()]); // Send pressed twice
  assert.deepEqual(both.map((r) => ("people" in r ? r.people : -1)).sort(), [0, 2]);
  for (const l of [a, b]) assert.deepEqual(await told(l.tenantId), [`${here.p.name}: Water will be off on Saturday`]);
  for (const l of [gone, next]) assert.deepEqual(await told(l.tenantId), []);
  assert.equal(await db.buildingNotice.count({ where: { propertyId: here.p.id } }), 1);
  const mine = await n.noticesFor({ startDate: a.startDate, unit: { propertyId: here.p.id } });
  assert.deepEqual(mine.map((x) => x.message), ["Water will be off on Saturday"]);
  assert.equal((await n.noticesFor({ startDate: await day(2), unit: { propertyId: here.p.id } })).length, 0, "not those from before they moved in");
  const empty = await place(1);
  assert.ok("error" in (await n.sendNotice({ propertyId: empty.p.id, message: "Hello there", email: false, formKey: randomUUID(), byId: boss.id })));
});

t("homes on offer without a photo are listed for the office; let, unlisted and agents' ones aren't", async () => {
  const { db, q } = await load();
  const bare = await place(1), let_ = await place(1), hidden = await place(1), agents = await place(1, (await mk("agent")).id);
  await letTo(let_.units[0], let_.p.landlordId);
  await db.unit.update({ where: { id: hidden.units[0].id }, data: { listed: false } });
  const ids = async () => (await db.property.findMany({ where: { AND: [q.noPhotos(), { id: { in: [bare, let_, hidden, agents].map((x) => x.p.id) } }] }, select: { id: true } })).map((x) => x.id);
  assert.deepEqual(await ids(), [bare.p.id]);
  const file = await db.file.findFirst({ select: { id: true } });
  if (file) { await db.property.update({ where: { id: bare.p.id }, data: { photoId: file.id } }); assert.deepEqual(await ids(), []); }
});
