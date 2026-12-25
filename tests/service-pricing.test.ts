import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_SERVICE_CATEGORIES } from "@/db";
import { TEMPLATES, hasPrices, lowest, nextVisitDate, priceJob, rankValue, readChoices, slotsLeft, type Pricing } from "@/lib/service-pricing";
import { track } from "@/lib/job-track";
import { agentNeeds, askFull, askShort } from "@/lib/sales";
import { canMove, JOB_FLOW } from "@/lib/rules";

const none = { addons: {}, counts: {}, pct: {}, off: {} };
const clean: Pricing = { base: { b1: 60_000, b2: 90_000 }, addons: { oven: 20_000, fridge: 10_000 }, counts: { bath: 15_000 }, pct: { deep: 50, sameday: 20 }, off: { weekly: 15, biweekly: 10 } };
const plumb: Pricing = { ...none, base: { leak: 40_000, tap: 30_000 }, callout: 20_000, pct: { evening: 25 } };
const day = { sameDay: false, slot: "morning" as const };
const total = (r: ReturnType<typeof priceJob>) => { assert.ok(r.ok, r.ok ? "" : r.error); return r.total; };

test("every kind of work has a way to price it, with no key used twice", () => {
  for (const c of ALL_SERVICE_CATEGORIES) {
    const t = TEMPLATES[c];
    assert.ok(t, c);
    for (const list of [t.options, t.addons ?? [], t.extras ?? [], t.counts ?? []]) assert.equal(new Set(list.map((x) => x.key)).size, list.length, c);
    assert.ok(t.kind === "tiers" ? t.options.length : t.callout, c);
  }
});

test("cleaning: size, extras, surcharges and the regular-visit discount", () => {
  assert.equal(total(priceJob("Cleaning", clean, { tier: "b2" }, day)), 90_000);
  assert.equal(total(priceJob("Cleaning", clean, { tier: "b2", addons: ["oven", "oven"], counts: { bath: 2 } }, day)), 140_000);
  assert.equal(total(priceJob("Cleaning", clean, { tier: "b2", repeat: "weekly" }, day)), 76_500);
  // Percentages are worked out on the job, not on each other: 90,000 + 45,000 + 18,000.
  const r = priceJob("Cleaning", clean, { tier: "b2", extras: ["deep"] }, { sameDay: true, slot: "morning" });
  assert.equal(total(r), 153_000);
  assert.ok(r.ok && r.lines.reduce((s, l) => s + l.amount, 0) === r.total);
});

test("plumbing: the visit fee is added once, and is all that's charged when nobody knows what is wrong", () => {
  assert.equal(total(priceJob("Plumbing", plumb, { tasks: { leak: 2, tap: 1 } }, day)), 130_000);
  assert.equal(total(priceJob("Plumbing", plumb, { tasks: { leak: 1 } }, { sameDay: false, slot: "evening" })), 75_000);
  const r = priceJob("Plumbing", plumb, {}, day);
  assert.ok(r.ok && r.needsQuote && r.total === 20_000);
});

test("made-up choices are refused, never priced at nothing", () => {
  for (const c of [{}, { tier: "b3" }, { tier: "toString" }, { tier: "b1", addons: ["laundry"] }, { tier: "b1", counts: { bath: -3 } }, { tier: "b1", counts: { bath: 1.5 } }, { tier: "b1", counts: { bath: 99 } }, { tier: "b1", repeat: "quarterly" as const }])
    assert.equal(priceJob("Cleaning", clean, c, day).ok, false, JSON.stringify(c));
  assert.equal(priceJob("Plumbing", plumb, { tasks: { heater: 1 } }, day).ok, false);
  assert.equal(priceJob("Plumbing", plumb, { tasks: { leak: 0.5 } }, day).ok, false);
  assert.deepEqual(readChoices("not json"), {});
  assert.deepEqual(readChoices('{"tier":5,"tasks":{"leak":"9"},"repeat":"toString","addons":[1,"oven"]}'), { tasks: {}, addons: ["oven"], counts: {}, extras: [], repeat: null });
});

test("the From price, and services without prices", () => {
  assert.equal(lowest("Cleaning", clean), 60_000);
  assert.equal(lowest("Plumbing", plumb), 20_000);
  assert.equal(hasPrices("Cleaning", { ...none, base: { leak: 5 } }), false);
  assert.equal(hasPrices("Structural", { ...none, base: {}, callout: 50_000 }), true);
  assert.equal(hasPrices("Cleaning", null), false);
});

test("regular visits keep their weekday or date and are always in the future", () => {
  assert.equal(nextVisitDate("2026-12-25", "weekly", "2026-12-25"), "2027-01-01");
  assert.equal(nextVisitDate("2026-12-01", "biweekly", "2026-12-25"), "2026-12-29");
  assert.equal(nextVisitDate("2027-01-31", "monthly", "2027-01-31"), "2027-02-28");
  assert.equal(nextVisitDate("2027-01-31", "monthly", "2027-02-28"), "2027-03-31");
  assert.equal(nextVisitDate("2026-11-30", "quarterly", "2026-12-25"), "2027-02-28");
});

test("today only offers times that aren't over, by Kampala time", () => {
  assert.deepEqual(slotsLeft(true, new Date("2026-12-25T08:59:00Z")), ["morning", "afternoon", "evening"]);
  assert.deepEqual(slotsLeft(true, new Date("2026-12-25T09:00:00Z")), ["afternoon", "evening"]);
  assert.deepEqual(slotsLeft(true, new Date("2026-12-25T17:30:00Z")), []);
  assert.equal(slotsLeft(false, new Date("2026-12-25T17:30:00Z")).length, 3);
});

test("best value: rating counts most, one lucky review doesn't win, no price goes last", () => {
  const r = rankValue([
    { n: "cheap, bad", price: 50_000, rating: 2, ratings: 20 }, { n: "good", price: 60_000, rating: 4.8, ratings: 20 },
    { n: "one review", price: 65_000, rating: 5, ratings: 1 }, { n: "no price", price: null, rating: 5, ratings: 50 },
  ]);
  assert.deepEqual([r[0].n, r[3].n], ["good", "no price"]);
});

test("the road map fills up step by step, and old jobs without times still make sense", () => {
  const at = new Date("2026-12-25T07:00:00Z");
  const j = { status: "assigned", createdAt: at, acceptedAt: null, onWayAt: null, etaMinutes: null, arrivedAt: null, startedAt: null, completedAt: null, tasks: null as unknown };
  const steps = [
    j, { ...j, status: "accepted", acceptedAt: at }, { ...j, status: "accepted", acceptedAt: at, onWayAt: at, etaMinutes: 30 }, { ...j, status: "accepted", arrivedAt: at },
    { ...j, status: "in_progress", tasks: [{ label: "a", done: false }, { label: "b", done: false }] }, { ...j, status: "in_progress", tasks: [{ label: "a", done: true }, { label: "b", done: false }] }, { ...j, status: "done", completedAt: at },
  ].map((x) => track(x)!);
  steps.reduce((a, b) => (assert.ok(b.percent > a.percent), b));
  assert.equal(steps.at(-1)!.percent, 100);
  assert.match(steps[2].headline, /10:30/); // Kampala time
  assert.equal(steps[5].headline, "Working: 1 of 2 done");
  assert.equal(track({ ...j, status: "cancelled" }), null);
  // Back to square one when it goes to somebody else, whatever times were left behind.
  assert.equal(track({ ...j, status: "open", acceptedAt: at, startedAt: at })!.percent, 4);
});

test("a price change can be asked for on an accepted or started job, never on a finished one", () => {
  assert.ok(canMove(JOB_FLOW, "accepted", "quoted") && canMove(JOB_FLOW, "in_progress", "quoted"));
  assert.ok(!canMove(JOB_FLOW, "done", "quoted") && !canMove(JOB_FLOW, "assigned", "in_progress"));
});

test("an agent's listing needs an approved agent, a photo and the owner's authority; the office can hold it", () => {
  const ok = { held: false, mandateFileId: 1, photos: 1, ownerStatus: "active" };
  assert.deepEqual(agentNeeds(ok), []);
  for (const x of [{ held: true }, { mandateFileId: null }, { photos: 0 }, { ownerStatus: "pending" }, { ownerStatus: "suspended" }]) assert.equal(agentNeeds({ ...ok, ...x }).length, 1);
});

test("prices show in the currency the seller chose", () => {
  assert.equal(askFull({ price: 363_545_000, usdPrice: 85_000 }), "US$85,000");
  assert.equal(askShort({ price: 1, usdPrice: 1_250_000 }), "US$1.25M");
  assert.match(askFull({ price: 85_000_000, usdPrice: null }), /^UGX 85,000,000$/);
});
