import test from "node:test";
import assert from "node:assert/strict";

const live = !!process.env.DATABASE_URL;
const t = live ? test : test.skip;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("kept answers: shared, renewed behind the scenes, forgotten on change, and a failure is never kept", async () => {
  const { remember, forget } = await import("../src/lib/remember");
  let n = 0;
  const load = async () => ++n;
  assert.deepEqual(await Promise.all([remember("a", 60, load), remember("a", 60, load)]), [1, 1]);
  forget("a");
  assert.equal(await remember("a", 60, load), 2);
  // Out of date, but within `stale`: the old answer at once, the new one next time.
  let m = 0;
  const slow = async () => { const x = ++m; if (x > 1) await wait(20); return x; };
  assert.equal(await remember("b", 0.01, slow, 60), 1);
  await wait(20);
  assert.equal(await remember("b", 0.01, slow, 60), 1);
  await wait(25);
  assert.equal(await remember("b", 0.01, slow, 60), 2);
  // Something changed while a new answer was on its way: that answer must not come back.
  await wait(60);
  void remember("b", 0.01, slow, 60);
  forget("b");
  await wait(40);
  assert.equal(await remember("b", 60, async () => 99), 99);
  let tries = 0;
  const bad = async () => { tries++; throw new Error("x"); };
  await assert.rejects(remember("c", 60, bad)); await wait(1);
  await assert.rejects(remember("c", 60, bad));
  assert.equal(tries, 2);
  forget("place"); // names only, never by chance: "places" stays
  assert.equal(await remember("places", 60, async () => 1), 1); forget("place");
  assert.equal(await remember("places", 60, async () => 2), 1);
});

test("the launch screen: no waiting, only known dashboards, and it stands on its own", async () => {
  const { GET } = await import("../src/app/app/route");
  const html = await GET().text();
  assert.ok(!/setTimeout|\/_next\//.test(html));
  const js = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
  const open = (cookie: string) => { let to = ""; new Function("document", "location", js)({ cookie }, { replace: (x: string) => { to = x; } }); return to; };
  assert.equal(open(""), "/");
  assert.equal(open("a=1; cv_start=landlord; b=2"), "/landlord");
  assert.equal(open("cv_start=manager"), "/manager");
  for (const bad of ["cv_start=tenant", "cv_start=//evil.com", "cv_start=indexof", "xcv_start=manager"]) assert.equal(open(bad), "/", bad);
});

test("opened from the app's old address: only that address is sent on", async () => {
  const { isOldHost, movedPage } = await import("../src/lib/start");
  const site = "https://casavillaproperties.com";
  assert.ok(isOldHost("casavilla-production.up.railway.app", site));
  for (const h of ["casavillaproperties.com", "localhost:3000", "healthcheck.railway.app", ""]) assert.ok(!isOldHost(h, site), h);
  assert.ok(!isOldHost("x.up.railway.app", "https://x.up.railway.app"), "never in circles");
  assert.match(movedPage(site), /href="https:\/\/casavillaproperties\.com"/);
});

test("back from Google into the app: straight on inside it, otherwise the window says so and closes", async () => {
  const { backInApp } = await import("../src/lib/google-back");
  const to = "/tenant?done=</script><b>\"x\"&y=1", html = backInApp(to);
  assert.equal(html.split("</script>").length, 2, "nothing in the address can break out");
  const js = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
  const run = (standalone: boolean) => {
    const did: string[] = [];
    new Function("matchMedia", "navigator", "location", "history", "BroadcastChannel", "setTimeout", "window", js)(
      () => ({ matches: standalone }), {}, { replace: (x: string) => did.push(`go ${x}`) }, { replaceState: (_: unknown, __: string, x: string) => did.push(`url ${x}`) },
      class { postMessage() { did.push("tell"); } }, (f: () => void) => f(), { close: () => did.push("close") });
    return did;
  };
  assert.deepEqual(run(true), [`go ${to}`]);
  assert.deepEqual(run(false), [`url ${to}`, "tell", "close"]);
});

t("lists asked for in one go say the same as one at a time", async () => {
  const { db } = await import("../src/db");
  const { tenantScore, tenantScores, marketRent, marketRents } = await import("../src/lib/insights");
  const { bookedNights, bookedNightsOf } = await import("../src/lib/stays");
  const { receiptData, receiptsData } = await import("../src/lib/receipts");
  // The oldest records: other tests are busy changing the newest ones.
  const tenants = (await db.lease.findMany({ select: { tenantId: true }, orderBy: { id: "asc" }, take: 8 })).map((l) => l.tenantId);
  const all = await tenantScores([...tenants, -1]);
  for (const x of tenants) assert.deepEqual(all.get(x), await tenantScore(x));
  assert.ok(all.has(-1), "someone with no history still gets a score");
  const units = await db.unit.findMany({ include: { property: true }, orderBy: { id: "asc" }, take: 8 });
  const rents = await marketRents(units.map((u) => ({ where: u.property, bedrooms: u.bedrooms, excludeUnitId: u.id })));
  for (const [i, u] of units.entries()) assert.deepEqual(rents[i], await marketRent(u.property, u.bedrooms, u.id));
  const nights = await bookedNightsOf(units.map((u) => u.id), "2026-01-01", "2027-12-31");
  for (const u of units) assert.deepEqual(nights.get(u.id), await bookedNights(u.id, "2026-01-01", "2027-12-31"));
  const pays = await db.payment.findMany({ take: 6, include: { tenant: true }, orderBy: { id: "asc" } });
  const u = pays[0]?.tenant;
  if (u) {
    const many = await receiptsData(pays.map((p) => p.id), u, true), one = (await Promise.all(pays.map((p) => receiptData(p.id, u, true)))).filter(Boolean);
    assert.deepEqual(many, one);
    assert.ok(many.every((r) => [r.p.lease.tenantId, r.p.recordedById].includes(u.id)), "only their own");
  }
});

t("rent charges are caught up the same whether for one lease or everyone, and a second look changes nothing", async () => {
  const { db } = await import("../src/db");
  const { ensureChargesFor } = await import("../src/lib/billing");
  const tag = Date.now().toString(36), now = new Date(), start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1));
  const user = (n: string, role: "tenant" | "landlord") => db.user.create({ data: { name: n, phone: "+256700000000", email: `${n}-${tag}@test.invalid`, passwordHash: "none", role } });
  const land = await user("spl", "landlord"), ten = await user("spt", "tenant");
  const p = await db.property.create({ data: { landlordId: land.id, name: `Speed ${tag}`, type: "Apartment", location: "Ntinda" } });
  const unit = await db.unit.create({ data: { propertyId: p.id, label: "S1", rent: 100000 } });
  const l = await db.lease.create({ data: { unitId: unit.id, tenantId: ten.id, landlordId: land.id, startDate: start, endDate: new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 1)), rent: 100000, deposit: 50000, dueDay: 1, status: "active", lateFeePct: 5, credit: 120000 } });
  const look = async () => ({ charges: (await db.charge.findMany({ where: { leaseId: l.id }, orderBy: { period: "asc" } })).map((c) => [c.period, c.amount, c.paid, c.status]), credit: (await db.lease.findUniqueOrThrow({ where: { id: l.id } })).credit });
  await ensureChargesFor("landlord", land.id);
  const first = await look();
  assert.ok(first.charges.some(([x]) => x === "DEPOSIT") && first.charges.filter(([x]) => /^\d{4}-/.test(String(x))).length >= 4, JSON.stringify(first));
  assert.ok(first.charges.some(([x]) => String(x).startsWith("LATE-")), "late fees too");
  assert.equal(first.credit, 0, "credit is used");
  await ensureChargesFor("landlord", land.id);
  await ensureChargesFor("landlord", land.id);
  assert.deepEqual(await look(), first);
  await db.charge.deleteMany({ where: { leaseId: l.id, period: { startsWith: "LATE-" }, paid: 0 } });
  await ensureChargesFor("all");
  assert.deepEqual(await look(), first, "a missing charge is noticed");
});

t("many notifications at once: each key only ever once", async () => {
  const { db } = await import("../src/db");
  const { notifyAll, notifyOnce } = await import("../src/lib/notify");
  const tag = Date.now().toString(36);
  const u = await db.user.create({ data: { name: "note", phone: "+256700000000", email: `note-${tag}@test.invalid`, passwordHash: "none", role: "tenant" } });
  await notifyOnce(`k1:${tag}`, u.id, "one");
  const n = await notifyAll([{ key: `k1:${tag}`, userId: u.id, message: "one" }, { key: `k2:${tag}`, userId: u.id, message: "two", link: "/x" }, { key: `k2:${tag}`, userId: u.id, message: "two again" }, { userId: null, message: "nobody" }, { userId: u.id, message: "no key" }]);
  assert.equal(n, 2);
  assert.deepEqual((await db.notification.findMany({ where: { userId: u.id }, orderBy: { id: "asc" } })).map((x) => x.message), ["one", "two", "no key"]);
});
