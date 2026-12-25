// A request closes when what it was about is gone: the home archived, let, sold or taken down, or the person suspended.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => {
  const [{ db }, c, removal, integrity] = await Promise.all([import("../src/db"), import("../src/lib/closing"), import("../src/lib/removal"), import("../src/lib/integrity")]);
  return { db, c, removal, integrity };
};
const people: number[] = [];
const DAY = 86_400_000, soon = () => new Date(Date.now() + 2 * DAY);
const mk = async (role: "landlord" | "tenant" | "agent" | "provider" | "manager", more = {}) => {
  const { db } = await load();
  const u = await db.user.create({ data: { name: `Test ${role}`, email: `${randomBytes(6).toString("hex")}@test.invalid`, phone: `+25671${1000000 + Math.floor(Math.random() * 8999999)}`, passwordHash: "x", role, status: "active", ...more } });
  people.push(u.id);
  return u;
};
const home = async (units = 1, landlordId?: number) => {
  const { db } = await load();
  const owner = landlordId ?? (await mk("landlord")).id;
  const p = await db.property.create({ data: { landlordId: owner, name: `Court ${randomBytes(4).toString("hex")}`, type: "Apartments", location: "Test" } });
  const made = [];
  for (let i = 1; i <= units; i++) made.push(await db.unit.create({ data: { propertyId: p.id, label: `Apt ${i}`, rent: 500_000, listed: true } }));
  return { p, units: made, owner };
};
const view = async (o: { unitId?: number; saleListingId?: number }, requesterId: number, hostId: number, more = {}) => (await load()).db.viewing.create({ data: { ...o, requesterId, hostId, at: soon(), ...more } });
const viewing = async (id: number) => (await load()).db.viewing.findUnique({ where: { id } });
const told = async (userId: number) => (await (await load()).db.notification.findMany({ where: { userId }, select: { message: true } })).map((n) => n.message);
const sale = async (ownerId: number, status = "active") => (await load()).db.saleListing.create({ data: { ownerId, kind: "land", title: `Plot ${randomBytes(3).toString("hex")}`, price: 1e7, location: "Test", status } });

after(async () => {
  if (!enabled) return;
  const { db } = await load();
  const mine = { in: people };
  await db.approvalRequest.deleteMany({ where: { requestedById: mine } });
  await db.tenantLink.deleteMany({ where: { tenantId: mine } });
  await db.job.deleteMany({ where: { requesterId: mine } });
  await db.order.deleteMany({ where: { buyerId: mine } });
  await db.product.deleteMany({ where: { providerId: mine } });
  await db.saleListing.deleteMany({ where: { ownerId: mine } });
  await db.charge.deleteMany({ where: { lease: { tenantId: mine } } });
  await db.lease.deleteMany({ where: { tenantId: mine } });
  await db.property.deleteMany({ where: { landlordId: mine } });
  await db.notification.deleteMany({ where: { userId: mine } });
  await db.user.deleteMany({ where: { id: mine } });
  await db.$disconnect();
});

t("an archived property's viewings, applications and untaken repairs close, and people are told once", async () => {
  const { db, c } = await load();
  const h = await home(), a = await mk("tenant"), b = await mk("tenant");
  const v = await view({ unitId: h.units[0].id }, a.id, h.owner), ok = await view({ unitId: h.units[0].id }, b.id, h.owner, { status: "confirmed" });
  const app = await db.application.create({ data: { unitId: h.units[0].id, tenantId: b.id } });
  const job = await db.job.create({ data: { requesterId: a.id, propertyId: h.p.id, category: "Plumbing", title: "Tap", description: "Leaks" } });
  await c.closeDeadRequests(people);
  assert.equal((await viewing(v.id))!.status, "requested", "nothing closes while the home is there");
  await db.property.update({ where: { id: h.p.id }, data: { archivedAt: new Date() } });
  await c.closeDeadRequests(people);
  await c.closeDeadRequests(people);
  assert.equal((await viewing(v.id))!.status, "cancelled");
  assert.equal((await viewing(ok.id))!.status, "cancelled");
  assert.equal((await db.application.findUniqueOrThrow({ where: { id: app.id } })).status, "rejected");
  assert.equal((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status, "cancelled");
  assert.equal((await told(a.id)).filter((m) => /viewing/.test(m)).length, 1);
  assert.equal((await told(b.id)).length, 2);
});

t("a let home closes its viewings, without telling the person who got it that it's gone", async () => {
  const { db, c } = await load();
  const h = await home(2), winner = await mk("tenant"), other = await mk("tenant");
  const w = await view({ unitId: h.units[0].id }, winner.id, h.owner), o = await view({ unitId: h.units[0].id }, other.id, h.owner), free = await view({ unitId: h.units[1].id }, other.id, h.owner);
  await db.unit.update({ where: { id: h.units[0].id }, data: { status: "occupied", listed: false } });
  await db.lease.create({ data: { unitId: h.units[0].id, tenantId: winner.id, landlordId: h.owner, startDate: new Date(), endDate: new Date(Date.now() + 300 * DAY), rent: 500_000 } });
  await c.closeDeadRequests(people);
  assert.deepEqual([(await viewing(w.id))!.status, (await viewing(o.id))!.status, (await viewing(free.id))!.status], ["cancelled", "cancelled", "requested"]);
  assert.deepEqual([(await told(winner.id)).length, (await told(other.id)).length], [0, 1]);
});

t("taken off the market by hand: unanswered viewings close; a confirmed one and applications stay", async () => {
  const { db, c } = await load();
  const h = await home(), a = await mk("tenant"), b = await mk("tenant");
  const asked = await view({ unitId: h.units[0].id }, a.id, h.owner), agreed = await view({ unitId: h.units[0].id }, b.id, h.owner, { status: "confirmed" });
  const app = await db.application.create({ data: { unitId: h.units[0].id, tenantId: b.id } });
  await db.unit.update({ where: { id: h.units[0].id }, data: { listed: false } });
  await c.closeDeadRequests(people);
  assert.deepEqual([(await viewing(asked.id))!.status, (await viewing(agreed.id))!.status], ["cancelled", "confirmed"]);
  assert.equal((await db.application.findUniqueOrThrow({ where: { id: app.id } })).status, "pending");
});

t("sold, withdrawn, sent back and expired listings close their viewings; under offer keeps them", async () => {
  const { c } = await load();
  const office = await mk("manager"), a = await mk("tenant");
  for (const [status, want] of [["sold", "cancelled"], ["withdrawn", "cancelled"], ["rejected", "cancelled"], ["expired", "cancelled"], ["under_offer", "requested"], ["pending", "requested"]]) {
    const v = await view({ saleListingId: (await sale(office.id, status)).id }, a.id, office.id);
    await c.closeDeadRequests(people);
    assert.equal((await viewing(v.id))!.status, want, status);
  }
});

t("a time that passed without an answer closes, isn't counted, and old ones aren't announced", async () => {
  const { db, c } = await load();
  const h = await home(), a = await mk("tenant"), b = await mk("tenant"), unitId = h.units[0].id;
  const late = await view({ unitId }, a.id, h.owner, { at: new Date(Date.now() - 3600_000) }), old = await view({ unitId }, b.id, h.owner, { at: new Date(Date.now() - 20 * DAY) });
  const went = await view({ unitId }, b.id, h.owner, { at: new Date(Date.now() - DAY), status: "confirmed" });
  assert.equal(await db.viewing.count({ where: { ...c.viewingsToAnswer(), unitId } }), 0);
  await c.closeDeadRequests(people);
  assert.deepEqual([(await viewing(late.id))!.status, (await viewing(old.id))!.status, (await viewing(went.id))!.status], ["declined", "declined", "confirmed"]);
  assert.deepEqual([(await told(a.id)).length, (await told(b.id)).length], [1, 0]);
});

t("a suspended person's requests close, and so do requests to a suspended owner", async () => {
  const { db, c } = await load();
  const h = await home(), gone = await mk("tenant"), fine = await mk("tenant"), bad = await mk("landlord");
  const v = await view({ unitId: h.units[0].id }, gone.id, h.owner), app = await db.application.create({ data: { unitId: h.units[0].id, tenantId: gone.id } });
  const link = await db.tenantLink.create({ data: { tenantId: fine.id, landlordId: bad.id, landlordPhone: bad.phone } });
  const x = await home(1, bad.id), v2 = await view({ unitId: x.units[0].id }, fine.id, bad.id);
  await db.user.updateMany({ where: { id: { in: [gone.id, bad.id] } }, data: { status: "suspended" } });
  await c.closeDeadRequests(people);
  assert.deepEqual([(await viewing(v.id))!.status, (await viewing(v2.id))!.status], ["cancelled", "cancelled"]);
  assert.equal((await db.application.findUniqueOrThrow({ where: { id: app.id } })).status, "withdrawn");
  assert.equal((await db.tenantLink.findUniqueOrThrow({ where: { id: link.id } })).status, "cancelled");
  assert.deepEqual([(await told(gone.id)).length, (await told(fine.id)).length], [0, 2]);
});

t("a suspended seller's unconfirmed order is cancelled and the stock goes back once", async () => {
  const { db, c } = await load();
  const s = await mk("provider"), b = await mk("tenant");
  const p = await db.product.create({ data: { providerId: s.id, name: "Paint", price: 1000, stock: 3, category: "Paint" } });
  const o = await db.order.create({ data: { productId: p.id, buyerId: b.id, providerId: s.id, quantity: 2, total: 2000 } });
  await db.user.update({ where: { id: s.id }, data: { status: "suspended" } });
  await Promise.all([c.closeDeadRequests(people), c.closeDeadRequests(people)]);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status, "cancelled");
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock, 5);
  assert.equal((await told(b.id)).length, 1);
});

t("approvals close once they could only fail; ones that still make sense wait", async () => {
  const { db, c } = await load();
  const boss = await mk("manager"), h = await home(), ten = await mk("tenant"), l1 = await mk("landlord", { status: "pending" }), l2 = await mk("landlord", { status: "suspended" });
  const lease = await db.lease.create({ data: { unitId: h.units[0].id, tenantId: ten.id, landlordId: h.owner, startDate: new Date(), endDate: soon(), rent: 500_000 } });
  const charge = (paid: number, period: string) => db.charge.create({ data: { leaseId: lease.id, period, description: "Rent", amount: 1000, paid, status: paid ? "paid" : "unpaid", dueDate: new Date() } });
  const ask = (kind: string, entity: string, entityId: number, payload: object) => db.approvalRequest.create({ data: { kind, entity, entityId, payload, summary: kind, reason: "test", requestedById: boss.id } });
  const done = await charge(1000, "2026-01"), owed = await charge(0, "2026-02");
  const rows = [
    [await ask("waive", "charge", done.id, { chargeId: done.id, amount: 500 }), "cancelled"], [await ask("waive", "charge", owed.id, { chargeId: owed.id, amount: 500 }), "pending"],
    [await ask("landlord", "user", l1.id, { landlordId: l1.id, from: "pending", commissionPct: 10 }), "pending"], [await ask("landlord", "user", l2.id, { landlordId: l2.id, from: "pending", commissionPct: 10 }), "cancelled"],
  ] as const;
  await c.closeDeadRequests(people);
  for (const [r, want] of rows) assert.equal((await db.approvalRequest.findUniqueOrThrow({ where: { id: r.id } })).status, want, r.summary);
  assert.equal((await told(boss.id)).length, 2);
});

t("a deleted unit passes its people to a free one just like it; a provider's open repair stops a removal", async () => {
  const { db, c, removal } = await load();
  const h = await home(2), a = await mk("tenant"), b = await mk("tenant"), p = await mk("provider"), [one, two] = h.units;
  await db.application.createMany({ data: [{ unitId: one.id, tenantId: a.id }, { unitId: one.id, tenantId: b.id }, { unitId: two.id, tenantId: b.id }] });
  const v = await view({ unitId: one.id }, a.id, h.owner);
  await db.$transaction((tx) => c.moveToTwin(tx, one));
  assert.equal((await viewing(v.id))!.unitId, two.id);
  assert.equal(await db.application.count({ where: { unitId: two.id, status: "pending" } }), 2);
  assert.deepEqual(await c.waitingOn({ unitIds: [two.id] }).then((x) => x.sort((m, n) => m - n)), [a.id, b.id].sort((m, n) => m - n));
  const j = await db.job.create({ data: { requesterId: a.id, propertyId: h.p.id, providerId: p.id, status: "accepted", category: "Plumbing", title: "Tap", description: "x" } });
  assert.equal((await removal.propertyRemoval(h.p.id)).mode, "blocked");
  await db.job.update({ where: { id: j.id }, data: { status: "done" } });
  assert.equal((await removal.propertyRemoval(h.p.id)).mode, "archive");
});

t("an agent's own unfinished listing isn't reported as waiting for the office", async () => {
  const { db, integrity } = await load();
  const agent = await mk("agent"), waiting = async () => (await integrity.runChecks()).find((x) => x.id === "sale-review-waiting")!.count;
  const before = await waiting(), l = await sale(agent.id, "pending");
  await db.$executeRaw`UPDATE sale_listings SET updated_at = now() - interval '5 days' WHERE id = ${l.id}`;
  assert.equal(await waiting(), before);
  await db.$executeRaw`UPDATE sale_listings SET held = true WHERE id = ${l.id}`;
  assert.equal(await waiting(), before + 1);
});
