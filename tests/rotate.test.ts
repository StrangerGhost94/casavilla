// Mixed order: it changes with the turn, holds still within one, is fair, and never repeats or loses a card.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { rotate, turnFrom, turnNow } from "../src/lib/rotate";

const T = turnNow(), rows = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, b: i % 8 }));
const plain = (turn: number, list = rows) => rotate(list, (r) => ({ id: r.id, group: r.b }), turn).map((r) => r.id);

test("same turn, same order; next turn, another; nothing lost", () => {
  assert.deepEqual(plain(T), plain(T));
  assert.deepEqual(plain(T), plain(T, [...rows].reverse()), "whatever order the database gives");
  assert.notDeepEqual(plain(T), plain(T + 1));
  assert.deepEqual([...plain(T)].sort((a, b) => a - b), rows.map((r) => r.id));
  assert.deepEqual([rotate([], () => ({ id: 1 })), plain(T, rows.slice(0, 1))], [[], [1]]);
  const at = (iso: string) => turnNow(Date.parse(iso));
  assert.equal(at("2026-12-26T08:00:00+03:00"), at("2026-12-26T11:59:59+03:00"));
  assert.equal(at("2026-12-26T12:00:00+03:00"), at("2026-12-26T11:59:59+03:00") + 1);
  assert.deepEqual([turnFrom(String(T - 1)), turnFrom("5"), turnFrom("x"), turnFrom(undefined), turnFrom(String(T + 9))], [T - 1, T, T, T, T]);
});

test("everyone gets the top spot, and the better-prepared get it more often", () => {
  const first = new Map<number, number>();
  for (let t = 0; t < 4000; t++) { const id = plain(T - t)[0]; first.set(id, (first.get(id) ?? 0) + 1); }
  assert.equal(first.size, 40);
  assert.ok(Math.min(...first.values()) > 60 && Math.max(...first.values()) < 145, "about 100 times each");
  const wins = { new: 0, bare: 0, let: 0 };
  for (let t = 0; t < 2000; t++) {
    const turn = T - t, old = new Date(0), now = new Date(turn * 4 * 3_600_000);
    const o = rotate([{ id: 1, k: "new" as const }, { id: 2, k: "bare" as const }, { id: 3, k: "let" as const }], (r) => ({ id: r.id, listedAt: r.k === "new" ? now : old, photos: r.k !== "bare", taken: r.k === "let" }), turn);
    wins[o[0].k]++;
  }
  assert.ok(wins.new > wins.bare && wins.bare > wins.let && wins.let > 50, JSON.stringify(wins));
});

test("one building never fills the screen while others are waiting", () => {
  for (let t = 0; t < 200; t++) {
    const o = rotate(rows, (r) => ({ id: r.id, group: r.b }), T - t).slice(0, 20);
    o.slice(1).forEach((r, i) => assert.notEqual(r.b, o[i].b));
  }
});

const t = process.env.DATABASE_URL && process.env.GEO_DB_TESTS ? test : test.skip;
const made = { users: [] as number[], props: [] as number[], sales: [] as number[] };
after(async () => {
  if (!made.users.length) return;
  const { db } = await import("../src/db");
  await db.saleListing.deleteMany({ where: { id: { in: made.sales } } });
  await db.property.deleteMany({ where: { id: { in: made.props } } });
  await db.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => 0);
  await db.$disconnect();
});

t("pages of a mixed list join up; Newest and price stay exact", async () => {
  const [{ db }, { listedUnits, countHomes }, { homesFilter, PAGE, saleCards, saleQuery }] = await Promise.all([import("../src/db"), import("../src/lib/queries"), import("../src/lib/browse")]);
  const word = `Mixville${randomBytes(3).toString("hex")}`, n = PAGE + 7;
  const owner = await db.user.create({ data: { name: "Mix Owner", email: `${word}@test.invalid`, phone: `+25673${1000000 + Math.floor(Math.random() * 8999999)}`, passwordHash: "x", role: "landlord", status: "active" } });
  made.users.push(owner.id);
  for (let i = 0; i < n; i++) {
    const p = await db.property.create({ data: { landlordId: owner.id, name: `P${i}`, type: "Apartments", location: word } });
    made.props.push(p.id);
    await db.unit.create({ data: { propertyId: p.id, label: "1", bedrooms: 2, rent: 500_000 + i, listed: true, mode: "long", listedAt: new Date(Date.now() - i * 86_400_000) } });
    made.sales.push((await db.saleListing.create({ data: { kind: "land", title: `L${i}`, description: "x", location: word, price: 10_000_000 + i, status: "active", ownerId: owner.id, publishedAt: new Date(Date.now() - i * 86_400_000) } })).id);
  }
  const homes = async (sp: Record<string, string>, page = 0) => (await listedUnits({ ...(await homesFilter({ q: word, ...sp })), withLet: true, skip: page * PAGE, limit: PAGE })).map((h) => h.rent);
  const turn = String(T);
  const both = [...(await homes({ turn })), ...(await homes({ turn }, 1))];
  assert.equal(new Set(both).size, n, "no home twice, none missing");
  assert.equal((await countHomes(await homesFilter({ q: word }))).cards, n);
  assert.notDeepEqual(both, [...(await homes({ turn: String(T - 1) })), ...(await homes({ turn: String(T - 1) }, 1))]);
  assert.deepEqual((await homes({ sort: "new" })).slice(0, 3), [500_000, 500_001, 500_002]);
  assert.deepEqual((await homes({ sort: "price_desc" })).slice(0, 2), [500_000 + n - 1, 500_000 + n - 2]);

  const q = await saleQuery({ q: word });
  const sale = [...(await saleCards(q, { turn })), ...(await saleCards(q, { turn }, 1))].map((l) => l.id);
  assert.equal(new Set(sale).size, n);
  assert.deepEqual((await saleCards(await saleQuery({ q: word, sort: "new" }), { sort: "new" })).slice(0, 2).map((l) => l.id), made.sales.slice(0, 2));
});
