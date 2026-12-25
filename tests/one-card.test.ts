// Four identical units are one card on the marketplace, and people who asked for one of them aren't turned away while another is free.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => {
  const [{ db }, q, pass, saved] = await Promise.all([import("../src/db"), import("../src/lib/queries"), import("../src/lib/pass-on"), import("../src/lib/saved")]);
  return { db, q, pass, saved };
};
const people: number[] = [];
const mk = async (role: "landlord" | "tenant") => {
  const { db } = await load();
  const u = await db.user.create({ data: { name: `Test ${role}`, email: `${randomBytes(5).toString("hex")}@test.invalid`, phone: `+25671${1000000 + Math.floor(Math.random() * 8999999)}`, passwordHash: "x", role, status: "active" } });
  people.push(u.id);
  return u;
};
const court = async (units: object[]) => {
  const { db } = await load();
  const landlord = await mk("landlord"), name = `Court ${randomBytes(4).toString("hex")}`;
  const property = await db.property.create({ data: { landlordId: landlord.id, name, type: "Apartments", location: "Test" } });
  const made = [];
  for (const [i, u] of units.entries()) made.push(await db.unit.create({ data: { propertyId: property.id, label: `Apt ${i + 1}`, rent: 500_000, ...u } }));
  return { landlord, name, property, units: made };
};
const let_ = async (unit: { id: number }, landlordId: number, tenantId: number) => {
  const { db, pass } = await load();
  return db.$transaction(async (tx) => {
    await tx.unit.update({ where: { id: unit.id }, data: { status: "occupied", listed: false } });
    await tx.lease.create({ data: { unitId: unit.id, tenantId, landlordId, startDate: new Date(), endDate: new Date(Date.now() + 365 * 86_400_000), rent: 500_000 } });
    return pass.passOnApplications(tx, unit.id, tenantId);
  });
};

after(async () => {
  if (!enabled) return;
  const { db } = await load();
  await db.lease.deleteMany({ where: { OR: [{ tenantId: { in: people } }, { landlordId: { in: people } }] } });
  await db.property.deleteMany({ where: { landlordId: { in: people } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

t("four units alike are one card that counts them, and paging and counts agree", async () => {
  const { q } = await load();
  const c = await court([{}, {}, {}, {}, { bedrooms: 2, rent: 900_000 }]);
  const cards = await q.listedUnits({ q: c.name });
  assert.deepEqual(cards.map((h) => [h.id, h.same]).sort((a, b) => a[0] - b[0]), [[c.units[0].id, 4], [c.units[4].id, 1]]);
  assert.deepEqual(await q.countHomes({ q: c.name }), { homes: 5, cards: 2 });
  const pages = [...await q.listedUnits({ q: c.name, limit: 1 }), ...await q.listedUnits({ q: c.name, limit: 1, skip: 1 }), ...await q.listedUnits({ q: c.name, limit: 1, skip: 2 })];
  assert.equal(new Set(pages.map((h) => h.id)).size, 2);
  assert.equal(pages.length, 2);
});

t("the card shows the photos of whichever unit was photographed, even once that one is let", async () => {
  const { db, q } = await load();
  const c = await court([{}, {}, {}]);
  const file = await db.file.findFirst({ select: { id: true } });
  if (!file) return;
  for (const label of ["Apt 1 · Kitchen", "Apt 1 · Bedroom"]) await db.propertyPhoto.create({ data: { propertyId: c.property.id, unitId: c.units[0].id, fileId: file.id, room: "kitchen", label } });
  await let_(c.units[0], c.landlord.id, (await mk("tenant")).id);
  const cards = await q.listedUnits({ q: c.name, withLet: true });
  assert.deepEqual(cards.map((h) => [h.id, h.same, h.photos, h.letAt]), [[c.units[1].id, 2, 2, null]]);
});

t("a let copy isn't shown beside a free one; when all are let there is one Let card", async () => {
  const { q } = await load();
  const c = await court([{}, {}]);
  await let_(c.units[0], c.landlord.id, (await mk("tenant")).id);
  assert.deepEqual((await q.listedUnits({ q: c.name, withLet: true })).map((h) => [h.id, !!h.letAt]), [[c.units[1].id, false]]);
  await let_(c.units[1], c.landlord.id, (await mk("tenant")).id);
  assert.deepEqual((await q.listedUnits({ q: c.name, withLet: true })).map((h) => [h.same, !!h.letAt]), [[0, true]]);
  assert.deepEqual(await q.countHomes({ q: c.name }), { homes: 0, cards: 1 });
  assert.deepEqual(await q.listedUnits({ q: c.name }), []);
});

t("an alert still hears about a new unit that joins an existing card", async () => {
  const { db, saved } = await load();
  const c = await court([{}]);
  const before = await saved.newestId("rent");
  assert.deepEqual(await saved.matchesAfter("rent", { q: c.name }, before), []);
  await db.unit.create({ data: { propertyId: c.property.id, label: "Apt 2", rent: 500_000 } });
  assert.deepEqual(await saved.matchesAfter("rent", { q: c.name }, before), [c.units[0].id]);
});

t("when a unit is let, the others who applied move to a free one like it, and are only turned away when none is left", async () => {
  const { db } = await load();
  const c = await court([{}, {}, { rent: 900_000 }]);
  const [a, b, d] = [await mk("tenant"), await mk("tenant"), await mk("tenant")];
  const app = (tenantId: number, unitId: number) => db.application.create({ data: { tenantId, unitId } });
  const won = await app(a.id, c.units[0].id), second = await app(b.id, c.units[0].id), both = await app(d.id, c.units[0].id), other = await app(d.id, c.units[1].id);
  const viewing = await db.viewing.create({ data: { unitId: c.units[0].id, requesterId: b.id, hostId: c.landlord.id, at: new Date(Date.now() + 86_400_000) } });
  await db.application.update({ where: { id: won.id }, data: { status: "approved" } });
  const r = await let_(c.units[0], c.landlord.id, a.id);
  assert.deepEqual(r.closed, []);
  assert.deepEqual(r.moved.map((m) => m.tenantId).sort(), [b.id, d.id].sort());
  const get = (id: number) => db.application.findUniqueOrThrow({ where: { id }, select: { unitId: true, status: true } });
  assert.deepEqual(await get(won.id), { unitId: c.units[0].id, status: "approved" });
  assert.deepEqual(await get(second.id), { unitId: c.units[1].id, status: "pending" });
  assert.equal((await get(both.id)).status, "rejected", "they already had one for the free unit");
  assert.equal((await get(other.id)).status, "pending");
  assert.equal((await db.viewing.findUniqueOrThrow({ where: { id: viewing.id } })).unitId, c.units[1].id);
  const last = await let_(c.units[1], c.landlord.id, b.id);
  assert.deepEqual(last.closed, [d.id], "the dearer unit isn't the same home");
});
