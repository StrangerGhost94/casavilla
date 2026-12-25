// Short stays: what a stay costs, which days can be picked, what a guest gets back, refunds that stay open until paid,
// money kept from cancelled stays in the reports, entry details, reviews and special prices.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { addDays, canStart, freeUntil, guestRefund, lastOut, priceLines, quote, roughSpot, ROUGH_METRES, POLICY_KEYS } from "../src/lib/stay-price";
import { distanceKm } from "../src/lib/geo-core";

const rates = { nightlyRate: 100_000, cleaningFee: 20_000 };

test("each night has its own price: special dates, then the weekend, then the usual one", () => {
  // 2030-01-03 is a Thursday.
  const r = { ...rates, weekendRate: 150_000, specials: [{ from: "2030-01-05", to: "2030-01-06", price: 300_000 }] };
  const q = quote(r, "2030-01-03", "2030-01-08");
  assert.deepEqual(q.prices, [100_000, 150_000, 300_000, 300_000, 100_000]);
  assert.equal(q.total, 950_000 + 20_000);
  assert.deepEqual(priceLines(q.prices), [{ price: 100_000, n: 2 }, { price: 150_000, n: 1 }, { price: 300_000, n: 2 }]);
});

test("the discount starts at 7 and 28 nights, comes off the nights and not the cleaning", () => {
  const r = { ...rates, weeklyPct: 10, monthlyPct: 25 };
  assert.equal(quote(r, "2030-01-01", "2030-01-07").discount, 0);
  assert.equal(quote(r, "2030-01-01", "2030-01-08").total, 630_000 + 20_000);
  assert.equal(quote(r, "2030-01-01", "2030-01-29").total, 2_100_000 + 20_000);
  assert.equal(quote({ ...r, monthlyPct: 0 }, "2030-01-01", "2030-01-29").pct, 10, "a month is never dearer than a week");
});

test("what a guest gets back follows the rule they booked under", () => {
  const stay = (cancelPolicy: string, more = {}) => ({ cancelPolicy, checkIn: "2030-02-01", nights: 3, nightly: 100_000, nightPrices: [100_000, 100_000, 200_000], discount: 0, cleaningFee: 20_000, total: 420_000, ...more });
  const back = (p: string, daysBefore: number, more = {}) => guestRefund(stay(p, more), addDays("2030-02-01", -daysBefore));
  assert.deepEqual([back("standard", 2), back("standard", 1)], [420_000, 320_000]);
  assert.equal(back("flexible", 1), 420_000);
  assert.deepEqual([back("moderate", 5), back("moderate", 4)], [420_000, 170_000]);
  assert.deepEqual([back("strict", 14), back("strict", 13), back("strict", 7), back("strict", 6)], [420_000, 220_000, 220_000, 20_000]);
  assert.equal(back("standard", 1, { discount: 40_000, total: 380_000 }), 380_000 - 90_000, "the first night is kept at the price paid");
  assert.equal(guestRefund(stay("standard", { nightPrices: [], nightly: 100_000, total: 320_000 }), "2030-01-31"), 220_000, "a booking from before prices varied");
  for (const p of POLICY_KEYS) for (let d = 0; d < 20; d++) assert.ok(back(p, d) >= 0 && back(p, d) <= 420_000);
  assert.equal(freeUntil("moderate", "2030-02-01", "2030-01-01"), "2030-01-27");
  assert.equal(freeUntil("moderate", "2030-02-01", "2030-01-28"), null);
});

test("the calendar: a stay can end the morning the next guest arrives, never run over them", () => {
  const taken = new Set(["2030-01-10", "2030-01-11"]), today = "2030-01-01";
  assert.equal(lastOut("2030-01-07", taken), "2030-01-10");
  assert.ok(canStart("2030-01-12", taken, today, 2) && canStart("2030-01-08", taken, today, 2));
  assert.ok(!canStart("2030-01-09", taken, today, 2), "too short before the next guest");
  assert.ok(!canStart("2029-12-31", taken, today, 1) && !canStart("2030-01-10", taken, today, 1));
});

test("the public spot is near the home, inside the shaded area, and not the home", () => {
  for (const [lat, lng] of [[0.347596, 32.58252], [0.0549, 32.4449], [-0.6051, 30.6549]]) {
    const r = roughSpot(lat, lng);
    assert.ok(distanceKm({ lat, lng }, r) * 1000 <= ROUGH_METRES);
    assert.equal(r.lat, Number(r.lat.toFixed(2)));
  }
});

// ── With a database ─────────────────────────────────────────────────────────
const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => {
  const [{ db }, stays, statements, reports, f, approvals, erase] = await Promise.all([import("../src/db"), import("../src/lib/stays"), import("../src/lib/statements"), import("../src/lib/reports"), import("../src/lib/format"), import("../src/lib/approvals"), import("../src/lib/account-deletion")]);
  return { db, stays, statements, reports, f, approvals, erase };
};
const people: number[] = [], places: number[] = [];
const mk = async (role: "landlord" | "tenant" | "manager", more = {}) => {
  const { db } = await load();
  const u = await db.user.create({ data: { name: `Test ${role}`, email: `${randomBytes(6).toString("hex")}@test.invalid`, phone: `+25671${1000000 + Math.floor(Math.random() * 8999999)}`, passwordHash: "x", role, status: "active", ...more } });
  people.push(u.id);
  return u;
};
const place = async (n = 1, more = {}) => {
  const { db } = await load();
  const owner = await mk("landlord", { commissionPct: 10 });
  const p = await db.property.create({ data: { landlordId: owner.id, name: `Stay ${randomBytes(4).toString("hex")}`, type: "Apartments", location: "Test" } });
  places.push(p.id);
  const units = [];
  for (let i = 1; i <= n; i++) units.push(await db.unit.create({ data: { propertyId: p.id, label: `S ${i}`, rent: 0, listed: true, mode: "short", nightlyRate: 100_000, cleaningFee: 20_000, maxGuests: 4, ...more } }));
  return { owner, p, units };
};
const day = async (n: number) => addDays((await load()).f.kampalaToday(), n);
const hold = async (guest: Awaited<ReturnType<typeof mk>>, unitId: number, from: number, to: number, seen?: number) => {
  const r = await (await load()).stays.holdBooking(guest, unitId, await day(from), await day(to), 1, "mtn", guest.phone, seen);
  if ("error" in r) throw new Error(r.error);
  return r;
};
const get = async (id: number) => (await load()).db.booking.findUniqueOrThrow({ where: { id } });

after(async () => {
  if (!enabled) return;
  const { db } = await load(), mine = { in: people };
  await db.approvalRequest.deleteMany({ where: { requestedById: mine } });
  await db.booking.deleteMany({ where: { unit: { propertyId: { in: places } } } });
  await db.property.deleteMany({ where: { id: { in: places } } });
  await db.notification.deleteMany({ where: { userId: mine } });
  await db.emailOutbox.deleteMany({ where: { toEmail: { endsWith: "@test.invalid" } } });
  await db.auditLog.deleteMany({ where: { actorId: mine } }).catch(() => 0); // the trail may refuse deletes
  await db.user.deleteMany({ where: { id: mine } }).catch(() => 0);
  await db.$disconnect();
});

t("a booking keeps the prices and rule it was made under, and refuses a price that changed", async () => {
  const { db, stays } = await load();
  const { units: [u] } = await place(1, { weeklyPct: 10, cancelPolicy: "moderate" }), guest = await mk("tenant");
  assert.deepEqual(await stays.setSpecial(u.id, { from: await day(20), to: await day(21), price: 250_000 }, false), { ok: true, places: 1 });
  await assert.rejects(hold(guest, u.id, 20, 27, 720_000), /price for these nights is now/);
  const b = await hold(guest, u.id, 20, 27);
  assert.deepEqual([b.nightsTotal, b.discount, b.total, b.cancelPolicy], [1_000_000, 100_000, 920_000, "moderate"]);
  await db.unit.update({ where: { id: u.id }, data: { nightlyRate: 999_000, cancelPolicy: "strict" } });
  assert.equal((await get(b.id)).cancelPolicy, "moderate");
});

t("special prices: for every place like it, never two for the same night", async () => {
  const { db, stays } = await load();
  const { units } = await place(3);
  await db.unit.update({ where: { id: units[2].id }, data: { bedrooms: 4 } });
  const s = { from: await day(30), to: await day(33), price: 400_000 };
  assert.deepEqual(await stays.setSpecial(units[0].id, s, true), { ok: true, places: 2 });
  assert.ok("error" in (await stays.setSpecial(units[1].id, { ...s, from: await day(33), to: await day(35) }, false)));
  assert.equal((await stays.specialsOf([units[2].id])).get(units[2].id)!.length, 0);
});

t("a late cancellation: the refund stays open until a second person approves it, and what was kept is income", async () => {
  const { db, stays, statements, reports, f, approvals, erase } = await load();
  const asker = await mk("manager"), boss = await mk("manager", { superAdmin: true }), guest = await mk("tenant");
  const { owner, units: [u] } = await place();
  const b = await hold(guest, u.id, 1, 4);
  await stays.confirmBooking(b.id);
  const month = f.kampalaToday().slice(0, 7), income = async () => (await statements.statement(owner.id, month)).income;
  assert.equal(await income(), 320_000);
  const before = await stays.refundsToPay();
  assert.deepEqual(await stays.cancelBooking(b.id, guest, null), { ok: true, refund: 220_000 });
  assert.equal(await stays.refundsToPay(), before + 1);
  assert.equal(await income(), 100_000, "the night kept is on the owner's statement");
  const rep = await reports.financialReport({ from: `${month}-01`, to: await day(1), label: "", preset: "custom" }, { landlordId: owner.id });
  assert.equal(rep.totals.collected, 100_000);
  assert.ok((await db.notification.count({ where: { userId: owner.id, message: { contains: "cancelled" } } })) === 1, "the owner is told");
  assert.ok((await erase.deletionBlockers(guest)).some((x) => x.includes("refund")));
  const r = await approvals.requestApproval(asker, { kind: "refund", entity: "booking", entityId: b.id, summary: "Refund", payload: { bookingId: b.id, amount: 220_000, ref: "MP123" }, reason: "sent" });
  assert.ok(r.ok);
  assert.equal(await stays.refundsToPay(), before, "waiting for approval isn't on the to-do list twice");
  assert.equal(await approvals.decide(r.ok ? r.id : 0, boss, true, "checked"), null);
  const done = await get(b.id);
  assert.ok(done.refundPaidAt && done.refundRef === "MP123");
  assert.equal(await db.notification.count({ where: { userId: guest.id, message: { contains: "has been sent" } } }), 1);
});

t("CasaVilla cancelling gives everything back; a full refund leaves no income", async () => {
  const { stays, statements, f } = await load();
  const boss = await mk("manager"), guest = await mk("tenant"), { owner, units: [u] } = await place(1, { cancelPolicy: "strict" });
  const b = await hold(guest, u.id, 1, 2);
  await stays.confirmBooking(b.id);
  await stays.cancelBooking(b.id, boss, null);
  assert.equal((await get(b.id)).refundDue, 120_000);
  assert.equal((await statements.statement(owner.id, f.kampalaToday().slice(0, 7))).income, 0);
});

t("money that arrives after the guest cancelled, or after the nights went to someone else, is owed back", async () => {
  const { db, stays } = await load();
  const guest = await mk("tenant"), other = await mk("tenant"), { units: [u] } = await place();
  const a = await hold(guest, u.id, 5, 7);
  await stays.cancelBooking(a.id, guest, null);
  await stays.confirmBooking(a.id); await stays.confirmBooking(a.id);
  assert.deepEqual([(await get(a.id)).status, (await get(a.id)).refundDue], ["cancelled", a.total]);
  assert.equal(await db.notification.count({ where: { userId: guest.id, message: { contains: "will refund" } } }), 1);
  const late = await hold(guest, u.id, 10, 12);
  await db.booking.update({ where: { id: late.id }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
  const won = await hold(other, u.id, 11, 13);
  await stays.confirmBooking(won.id); await stays.confirmBooking(late.id);
  assert.deepEqual([(await get(late.id)).status, (await get(late.id)).refundDue, (await get(won.id)).status], ["cancelled", late.total, "confirmed"]);
});

t("entry details: only a paid guest, from two days before until they leave", async () => {
  const { db, stays, f } = await load();
  const { units: [u] } = await place();
  await db.stayArrival.create({ data: { unitId: u.id, arrivalInfo: "Gate code 1234" } });
  const see = async (status: string, a: number, b: number) => stays.arrivalFor({ status, unitId: u.id, checkIn: f.dateOnly(await day(a)), checkOut: f.dateOnly(await day(b)) });
  assert.equal(await see("confirmed", 2, 4), "Gate code 1234");
  assert.equal(await see("confirmed", -1, 0), "Gate code 1234");
  for (const [s, a, b] of [["confirmed", 3, 4], ["pending", 1, 2], ["cancelled", 1, 2], ["completed", -3, -1]] as const) assert.equal(await see(s, a, b), null, `${s} ${a}`);
});

t("reviews: only the guest, only after leaving, once, within two weeks; stars shared by places alike", async () => {
  const { db, stays, f, erase } = await load();
  const guest = await mk("tenant"), other = await mk("tenant"), { units } = await place(3);
  await db.unit.update({ where: { id: units[2].id }, data: { bedrooms: 4 } });
  const past = async (a: number, b: number, status = "completed") => db.booking.create({ data: { unitId: units[0].id, guestId: guest.id, checkIn: f.dateOnly(await day(a)), checkOut: f.dateOnly(await day(b)), nights: b - a, nightly: 100_000, total: 100_000 * (b - a), status, reference: randomBytes(8).toString("hex"), paidAt: new Date() } });
  const b = await past(-3, -1);
  assert.ok("error" in (await stays.reviewStay(other, b.id, 1, null)));
  assert.deepEqual(await stays.reviewStay(guest, b.id, 4, "Lovely"), { ok: true });
  assert.ok("error" in (await stays.reviewStay(guest, b.id, 1, null)));
  for (const x of [await past(-30, -20), await past(-1, 3, "confirmed"), await past(4, 5, "cancelled")]) assert.ok("error" in (await stays.reviewStay(guest, x.id, 5, null)));
  const stars = await stays.ratingsOf(await db.unit.findMany({ where: { id: { in: units.map((u) => u.id) } } }));
  assert.deepEqual(units.map((u) => stars.get(u.id)!.rating), [4, 4, null]);
  await db.booking.deleteMany({ where: { guestId: guest.id, status: "confirmed" } });
  await erase.eraseAccount(guest.id, null, "self");
  assert.deepEqual([(await get(b.id)).rating, (await get(b.id)).review], [4, null], "their words go, the stars stay");
});
