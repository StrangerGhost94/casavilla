// The rent money, against a real (throwaway) database: raising rent, matching payments to what's owed, credit, late
// fees, reversals, move-out, and the headline figures. Makes its own landlord and tenants, and removes them afterwards.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => {
  const [billing, stats, reports, format, rules, { db }] = await Promise.all([
    import("../src/lib/billing"), import("../src/lib/portfolio-stats"), import("../src/lib/reports"), import("../src/lib/format"), import("../src/lib/rules"), import("../src/db"),
  ]);
  return { billing, stats, reports, format, rules, db };
};
const people: number[] = [];
const id = () => randomBytes(5).toString("hex");
const utc = (s: string) => new Date(`${s}T00:00:00Z`);
const shift = (month: string, n: number) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const addDays = (d: string, n: number) => new Date(utc(d).getTime() + n * 86400000).toISOString().slice(0, 10);

async function home(o: { monthsAgo?: number; startDate?: string; rent?: number; deposit?: number; dueDay?: number; credit?: number; lateFeePct?: number; nextRent?: number; nextRentFrom?: string } = {}) {
  const { db, format } = await load();
  const month = format.kampalaToday().slice(0, 7);
  const mk = (role: "landlord" | "tenant") => db.user.create({ data: { name: `Test ${role}`, email: `${id()}@test.invalid`, phone: "+256700000000", passwordHash: "x", role, status: "active" } });
  const landlord = await mk("landlord"), tenant = await mk("tenant");
  people.push(landlord.id, tenant.id);
  const property = await db.property.create({ data: { landlordId: landlord.id, name: `Test ${id()}`, type: "Apartments", location: "Test" } });
  const unit = await db.unit.create({ data: { propertyId: property.id, label: "T1", bedrooms: 1, rent: o.rent ?? 100_000, status: "occupied", listed: false } });
  const lease = await db.lease.create({ data: {
    unitId: unit.id, tenantId: tenant.id, landlordId: landlord.id, startDate: utc(o.startDate ?? `${shift(month, -(o.monthsAgo ?? 2))}-01`), endDate: utc(`${shift(month, 10)}-01`),
    rent: o.rent ?? 100_000, deposit: o.deposit ?? 0, dueDay: o.dueDay ?? 1, credit: o.credit ?? 0, lateFeePct: o.lateFeePct ?? 0, nextRent: o.nextRent, nextRentFrom: o.nextRentFrom ? utc(o.nextRentFrom) : null,
  } });
  const fresh = () => db.lease.findUniqueOrThrow({ where: { id: lease.id } });
  const charges = (kind?: string) => db.charge.findMany({ where: { leaseId: lease.id, ...(kind ? { kind } : {}) }, orderBy: [{ dueDate: "asc" }, { id: "asc" }] });
  const pending = (amount: number, chargeId: number) => db.payment.create({ data: { leaseId: lease.id, tenantId: tenant.id, chargeId, amount, method: "cash", reference: `T${id()}`, status: "pending" } });
  return { month, landlord, tenant, property, unit, lease, fresh, charges, pending };
}

after(async () => {
  if (!enabled) return;
  const { db } = await load();
  const mine = { lease: { landlordId: { in: people } } };
  await db.payout.deleteMany({ where: { payment: mine } });
  await db.allocation.deleteMany({ where: { charge: mine } });
  await db.payment.deleteMany({ where: mine });
  await db.charge.deleteMany({ where: mine });
  await db.lease.deleteMany({ where: { landlordId: { in: people } } });
  await db.property.deleteMany({ where: { landlordId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.messageOutbox.deleteMany({ where: { userId: { in: people } } });
  await db.emailOutbox.deleteMany({ where: { toEmail: { endsWith: "@test.invalid" } } });
  // The audit trail can't be deleted (by design), so the people it names stay, switched off.
  await db.user.updateMany({ where: { id: { in: people } }, data: { status: "suspended" } });
  await db.$disconnect();
});

t("each month's rent is raised once, however many times or at once it runs", async () => {
  const { billing, format } = await load();
  const h = await home({ monthsAgo: 2, deposit: 50_000, dueDay: 5 });
  await Promise.all([1, 2, 3].map(async () => billing.ensureCharges(await h.fresh())));
  await billing.ensureCharges(await h.fresh());
  // Next month's rent appears a week before it's due, so on the last days of a month there is one more.
  const next = shift(h.month, 1), early = `${next}-05` <= addDays(format.kampalaToday(), billing.RAISE_AHEAD_DAYS);
  const rent = await h.charges("rent");
  assert.deepEqual(rent.map((c) => c.period), [shift(h.month, -2), shift(h.month, -1), h.month, ...(early ? [next] : [])]);
  assert.ok(rent.every((c) => c.amount === 100_000 && c.dueDate.toISOString().slice(8, 10) === "05"));
  assert.equal((await h.charges("deposit")).length, 1);
});

t("a due day that some months don't have is refused by the database", async () => {
  await load();
  await assert.rejects(home({ dueDay: 31 }), /leases_values_chk/);
});

t("an agreed rent change applies from its month and never before", async () => {
  const { billing, format } = await load();
  const from = `${format.kampalaToday().slice(0, 7)}-01`;
  const h = await home({ monthsAgo: 1, nextRent: 130_000, nextRentFrom: from });
  await billing.ensureCharges(await h.fresh());
  const [before, now] = await h.charges("rent");
  assert.equal(before.amount, 100_000); assert.equal(now.amount, 130_000);
  const l = await h.fresh();
  assert.equal(l.rent, 130_000); assert.equal(l.nextRent, null);
});

t("money goes to the chosen charge first, then the oldest, and the rest is kept as credit", async () => {
  const { billing, db } = await load();
  const h = await home({ monthsAgo: 2 });
  await billing.ensureCharges(await h.fresh());
  const cs = await h.charges("rent"), p = await h.pending(150_000, cs[2].id);
  await billing.completePayment(p.id);
  assert.deepEqual((await h.charges("rent")).slice(0, 3).map((c) => c.paid), [50_000, 0, 100_000]);
  assert.deepEqual((await h.charges("rent")).slice(0, 3).map((c) => c.status), ["partial", "unpaid", "paid"]);
  const owed = await billing.leaseBalance(h.lease.id);
  const big = await h.pending(owed + 30_000, cs[0].id);
  await billing.completePayment(big.id);
  assert.equal(await billing.leaseBalance(h.lease.id), 0);
  assert.equal((await h.fresh()).credit, 30_000);
  const parts = await db.allocation.aggregate({ _sum: { amount: true }, where: { charge: { leaseId: h.lease.id } } });
  assert.equal(parts._sum.amount! + 30_000, 150_000 + owed + 30_000, "every shilling is accounted for");
});

t("a payment confirmed twice at the same moment counts once", async () => {
  const { billing, db } = await load();
  const h = await home({ monthsAgo: 1 });
  await billing.ensureCharges(await h.fresh());
  const [first] = await h.charges("rent"), p = await h.pending(60_000, first.id);
  await Promise.all([billing.completePayment(p.id), billing.completePayment(p.id), billing.completePayment(p.id)]);
  assert.equal((await h.charges("rent"))[0].paid, 60_000);
  assert.equal(await db.allocation.count({ where: { paymentId: p.id } }), 1);
  assert.match((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).receiptNo!, /^CV-\d{4}-\d{6,}$/);
});

t("two payments at the same moment never overfill a charge", async () => {
  const { billing } = await load();
  const h = await home({ monthsAgo: 0, startDate: undefined });
  await billing.ensureCharges(await h.fresh());
  const before = await billing.leaseBalance(h.lease.id), [c] = await h.charges("rent");
  const [a, b] = [await h.pending(80_000, c.id), await h.pending(80_000, c.id)];
  await Promise.all([billing.completePayment(a.id), billing.completePayment(b.id)]);
  assert.ok((await h.charges()).every((x) => x.paid <= x.amount));
  assert.equal(before - (await billing.leaseBalance(h.lease.id)) + (await h.fresh()).credit, 160_000);
});

t("rent paid ahead settles the next rent by itself", async () => {
  const { billing } = await load();
  const h = await home({ monthsAgo: 0, credit: 100_000 });
  await billing.ensureCharges(await h.fresh());
  assert.equal((await h.charges("rent"))[0].status, "paid");
  assert.equal((await h.fresh()).credit, 0);
});

t("a late fee is added once per late month, and only after the days of grace", async () => {
  const { billing, format, rules } = await load();
  const today = format.kampalaToday();
  const h = await home({ monthsAgo: 2, lateFeePct: 10 });
  await billing.ensureCharges(await h.fresh()); await billing.ensureCharges(await h.fresh());
  const late = (await h.charges("rent")).filter((c) => c.dueDate < utc(addDays(today, -rules.LATE_FEE_GRACE_DAYS)));
  const fees = await h.charges("late_fee");
  assert.deepEqual(fees.map((f) => f.period).sort(), late.map((c) => `LATE-${c.period}`).sort());
  assert.ok(late.length >= 2 && fees.every((f) => f.amount === 10_000));
});

t("reversing a cash payment makes the rent owed again, and is refused once its credit is spent", async () => {
  const { billing, db } = await load();
  const h = await home({ monthsAgo: 1 });
  await billing.ensureCharges(await h.fresh());
  const before = await billing.leaseBalance(h.lease.id), [c] = await h.charges("rent");
  const p = await h.pending(before + 40_000, c.id);
  await billing.completePayment(p.id);
  await billing.reversePayment(p.id, h.landlord.id, "test");
  assert.equal(await billing.leaseBalance(h.lease.id), before);
  assert.equal((await h.fresh()).credit, 0);
  assert.equal((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status, "reversed");
  const p2 = await h.pending(before + 40_000, c.id);
  await billing.completePayment(p2.id);
  await db.lease.update({ where: { id: h.lease.id }, data: { credit: 0 } });
  await assert.rejects(billing.reversePayment(p2.id, h.landlord.id, "test"), /already been used/);
});

t("move-out: the deposit covers what's owed and the rest is due back", async () => {
  const { billing, format } = await load();
  const h = await home({ monthsAgo: 1, deposit: 500_000 });
  await billing.ensureCharges(await h.fresh());
  const [dep] = await h.charges("deposit"), p = await h.pending(500_000, dep.id);
  await billing.completePayment(p.id);
  const today = format.kampalaToday();
  const owed = (await h.charges("rent")).filter((c) => c.period <= today.slice(0, 7)).reduce((s, c) => s + c.amount - c.paid, 0);
  const r = await billing.settleLease(h.lease.id, today, true);
  assert.equal(r.depositUsed, owed); assert.equal(r.settlement, 500_000 - owed); assert.equal(r.owed, 0);
  assert.equal((await h.fresh()).status, "ended");
});

t("money for older debts never makes this month's rent look paid", async () => {
  const { billing, stats, reports, db } = await load();
  const h = await home({ monthsAgo: 1 });
  await db.unit.create({ data: { propertyId: h.property.id, label: "Stay", bedrooms: 1, rent: 0, status: "vacant", listed: false, mode: "short", nightlyRate: 1000 } });
  await billing.ensureCharges(await h.fresh());
  const [old] = await h.charges("rent"), p = await h.pending(100_000, old.id);
  await billing.completePayment(p.id);
  let s = await stats.portfolioStats(h.landlord.id);
  assert.equal(s.collected, 100_000); assert.equal(s.olderDebts, 100_000);
  assert.equal(s.due_month, 100_000); assert.equal(s.left_month, 100_000, "none of this month's rent is paid yet");
  assert.deepEqual([s.units, s.occupied, s.vacant, s.stays], [1, 1, 0, 1], "a short stay is not an empty home");
  const report = async () => (await reports.financialReport(reports.periodFrom({ period: "this-month" }), { landlordId: h.landlord.id })).totals;
  assert.equal((await report()).collectionRate, 0); assert.equal((await report()).collected, 100_000);
  const now = (await h.charges("rent")).find((c) => c.period === h.month)!;
  await billing.completePayment((await h.pending(40_000, now.id)).id);
  s = await stats.portfolioStats(h.landlord.id);
  assert.equal(s.left_month, 60_000); assert.equal(s.olderDebts, 100_000); assert.equal(s.collected, 140_000);
});

t("a share is never shown as 100% while something is still owed", async () => {
  const { reports } = await load();
  assert.equal(reports.share(999, 1000), 99); assert.equal(reports.share(1000, 1000), 100); assert.equal(reports.share(0, 0), null);
});
