// Being found: no link or sitemap entry leads to an empty page, the sitemap never silently loses its listings,
// guides link only to pages that exist, and Bing hears about each page once.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { areaHref, areaOf, bedsFrom, POPULAR_AREAS, worthListing } from "../src/lib/seo";
import { GUIDES } from "../src/lib/guides";

test("the area in an address is the one people search for", () => {
  assert.equal(areaOf("Plot 4, Ntinda, Nakawa Division, Kampala"), "Ntinda");
  assert.equal(areaOf("Kira Ward, Kira Division, Kira Municipality, Wakiso"), "Kira");
  assert.equal(areaOf("Seguku Ward, Ndejje Division, Wakiso"), "Seguku");
  assert.equal(areaOf("John Stone Road, Church Zone, Entebbe Municipality, Wakiso"), "Entebbe");
  assert.equal(areaOf("Kampala"), "Kampala");
  assert.equal(areaOf(""), "Kampala");
});

test("sizes have one address each, and a page needs enough on it", () => {
  assert.equal(areaHref("houses-for-rent", "Ntinda", 2), "/houses-for-rent/ntinda/2-bedroom");
  assert.equal(areaHref("houses-for-rent", "Ntinda", 0), "/houses-for-rent/ntinda/studio");
  assert.deepEqual([bedsFrom("studio"), bedsFrom("3-bedroom"), bedsFrom("0-bedroom"), bedsFrom("2-Bedroom"), bedsFrom("cheap")], [0, 3, null, null, null]);
  assert.deepEqual([worthListing("Ntinda", 1), worthListing("Ntinda", 0), worthListing("Boma A", 1), worthListing("Boma A", 2), worthListing("Ntinda", 2, 2), worthListing("Ntinda", 3, 2)], [true, false, false, true, false, true]);
});

test("guides: unique, complete, and every link goes to a page that exists", () => {
  assert.equal(new Set(GUIDES.map((g) => g.slug)).size, GUIDES.length);
  const exists = (path: string) => {
    const p = path.split(/[?#]/)[0].slice(1).split("/");
    if (p[0] === "guides" && p[1]) return GUIDES.some((g) => g.slug === p[1]);
    if (p[0] === "houses-for-rent") return POPULAR_AREAS.some((a) => a.toLowerCase() === p[1]);
    return existsSync(`src/app/(public)/${p.join("/")}/page.tsx`);
  };
  for (const g of GUIDES) {
    assert.ok(g.sources.length && g.sections.length > 3 && g.intro.length < 165, g.slug);
    const links = [g.next[0], ...[...JSON.stringify(g.sections).matchAll(/\]\((\/[^)]*)\)/g)].map((m) => m[1])];
    for (const l of links) assert.ok(exists(l), `${g.slug} → ${l}`);
  }
});

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const made: { users: number[]; props: number[] } = { users: [], props: [] };
after(async () => {
  if (!enabled) return;
  const { db } = await import("../src/db");
  await db.marker.deleteMany({ where: { key: { startsWith: "indexnow" } } });
  await db.property.deleteMany({ where: { id: { in: made.props } } });
  await db.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => 0);
  await db.$disconnect();
});

t("areas, sizes and the sitemap follow what is really on offer", async () => {
  const [{ db }, { loadAreas }, { sitePages }, { forget }, { rentIn }] = await Promise.all([import("../src/db"), import("../src/lib/area-map"), import("../src/lib/site-pages"), import("../src/lib/remember"), import("../src/lib/seo-areas")]);
  const owner = await db.user.create({ data: { name: "Seo Owner", email: `${randomBytes(6).toString("hex")}@test.invalid`, phone: `+25672${1000000 + Math.floor(Math.random() * 8999999)}`, passwordHash: "x", role: "landlord", status: "active" } });
  made.users.push(owner.id);
  const homes = [];
  for (let i = 0; i < 3; i++) {
    const p = await db.property.create({ data: { landlordId: owner.id, name: `Zeb ${i}`, type: "Apartments", location: "Zebuwanga, Testshire" } });
    made.props.push(p.id);
    homes.push(await db.unit.create({ data: { propertyId: p.id, label: "1", bedrooms: 2, rent: 700_000 + i, listed: true, mode: "long" } }));
  }
  const urls = async () => { forget("seo"); return (await sitePages()).map((p) => new URL(p.url).pathname); };
  const area = async () => (await loadAreas()).find((a) => a.name === "Zebuwanga");
  assert.deepEqual([(await area())!.count["houses-for-rent"], (await area())!.beds[2]], [3, 3]);
  assert.equal((await rentIn("Zebuwanga")).length, 3, "the page shows what the link promised");
  let u = await urls();
  assert.ok(u.includes("/houses-for-rent/zebuwanga") && u.includes("/houses-for-rent/zebuwanga/2-bedroom") && u.includes("/guides/buying-land-in-uganda"));
  assert.ok(homes.every((h) => u.some((x) => x.startsWith(`/listings/${h.id}-`))));
  assert.equal(new Set(u).size, u.length, "each address once");
  const kampala = (await loadAreas()).find((a) => a.name === "Kampala");
  assert.ok(!kampala || (await rentIn("Kampala")).every((r) => r.location !== "Zebuwanga, Testshire"), "a home upcountry isn't in Kampala");
  await db.unit.updateMany({ where: { id: { in: homes.slice(1).map((h) => h.id) } }, data: { status: "occupied" } });
  u = await urls();
  assert.ok(!u.some((x) => x.startsWith("/houses-for-rent/zebuwanga")), "one home in a little-known place isn't a page for Google");
});

t("the sitemap is made on request, and an error is an error, not an empty list", async () => {
  const src = readFileSync("src/app/sitemap.ts", "utf8") + readFileSync("src/lib/site-pages.ts", "utf8");
  assert.match(src, /dynamic = "force-dynamic"/);
  assert.doesNotMatch(src, /catch\(/);
});

t("Bing is told once about each page, only from the live site, and again after a failure", async () => {
  const [{ db }, { INDEXNOW_KEY, tellSearchEngines }] = await Promise.all([import("../src/db"), import("../src/lib/indexnow")]);
  assert.equal(readFileSync(`public/${INDEXNOW_KEY}.txt`, "utf8"), INDEXNOW_KEY);
  const sent: { urlList: string[]; keyLocation: string }[] = [];
  const say = (status: number) => (async (_: unknown, o: RequestInit) => { sent.push(JSON.parse(String(o.body))); return new Response(null, { status }); }) as unknown as typeof fetch;
  const nextDay = () => db.marker.deleteMany({ where: { key: { startsWith: "indexnow-day:" } } });
  await nextDay();
  assert.equal(await tellSearchEngines(say(200), false), 0);
  assert.equal(await tellSearchEngines(say(200)), 0, "off outside the live site");
  assert.equal(sent.length, 0);
  await assert.rejects(tellSearchEngines(say(429), true), /429/);
  assert.equal(await tellSearchEngines(say(200), true), 0, "not again the same day");
  await nextDay();
  const n = await tellSearchEngines(say(200), true);
  assert.ok(n > 15 && sent[1].urlList.length === n);
  assert.ok(sent[1].urlList.every((x) => !/^\/(manager|tenant|landlord|agent|pay|receipts)(\/|$)/.test(new URL(x).pathname)));
  await nextDay();
  assert.equal(await tellSearchEngines(say(200), true), 0, "nothing new to say");
});
