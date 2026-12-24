import test from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { backFrom, parentOf, publicParent, step, type Stop } from "../src/lib/trail";

const walk = (...urls: string[]) => urls.reduce<Stop[]>((t, u) => step(t, u, false), []);
const back = (...urls: string[]) => backFrom(walk(...urls))?.url ?? null;

test("back returns to the page they came from, filters included", () => {
  assert.equal(back("/manager", "/profile", "/manager/activity"), "/profile");
  assert.equal(back("/manager", "/manager/jobs?status=open", "/manager/jobs/4"), "/manager/jobs?status=open");
  assert.equal(back("/listings", "/listings?area=5", "/listings/9"), "/listings?area=5");
  assert.equal(back("/manager/people/34"), null, "opened from an alert");
});

test("a settings section closes before the page is left", () => {
  assert.equal(back("/manager", "/profile", "/profile?open=appearance"), "/profile");
  assert.equal(back("/manager", "/profile", "/profile?open=appearance", "/profile?open=password"), "/profile");
  assert.equal(back("/manager", "/profile", "/profile?open=appearance", "/profile"), "/manager");
});

test("back skips forms that were sent, payments and sign-in", () => {
  assert.equal(back("/landlord", "/landlord/sale", "/landlord/sale/new", "/landlord/sale/7"), "/landlord/sale");
  assert.equal(back("/tenant", "/tenant/rent", "/tenant/pay/3", "/pay/AB1", "/receipts/2"), "/tenant/rent");
  assert.equal(back("/listings/9", "/login", "/viewings"), "/listings/9");
  assert.equal(back("/manager", "/manager/people", "/login", "/tenant/rent"), null, "another person's pages are forgotten");
});

test("back can't bounce between two pages", () => {
  const t = walk("/manager", "/manager/people", "/manager/people/3", "/manager/people");
  assert.equal(backFrom(t)?.url, "/manager");
  assert.equal(backFrom(t)?.direct, false, "the browser's own previous page is a different one");
  const popped = step(walk("/manager", "/manager/people", "/manager/people/3"), "/manager/people", true);
  assert.deepEqual(backFrom(popped), { url: "/manager", direct: true });
});

test("a page opened again from somewhere else goes back there, never in circles", () => {
  assert.equal(back("/manager", "/manager/properties", "/profile", "/manager/areas", "/manager/properties"), "/manager/areas");
  let t = walk("/manager", "/manager/properties", "/profile", "/manager/areas", "/manager/properties");
  const seen: string[] = [];
  for (let b = backFrom(t); b; b = backFrom(t)) { seen.push(b.url); t = step(t, b.url, b.direct); assert.ok(seen.length < 10); }
  assert.deepEqual(seen, ["/manager/areas", "/profile", "/manager"]);
  assert.equal(back("/manager", "/manager/sale", "/manager/sale/7", "/manager/sale/7/edit", "/manager/sale/7"), "/manager/sale");
});

test("every page's parent exists", () => {
  const pages = globSync("src/app/**/page.tsx").map((f) => "/" + f.split("/").slice(2, -1).filter((s) => !s.startsWith("(")).join("/"));
  const exists = (p: string) => pages.some((r) => new RegExp(`^${r.replace(/\[[^\]]+\]/g, "[^/]+")}$`).test(p));
  const inPortal = pages.filter((p) => /^\/(manager|landlord|tenant|provider|agent)(\/|$)/.test(p));
  assert.ok(inPortal.length > 60);
  for (const p of inPortal) {
    const at = p.replace(/\[[^\]]+\]/g, "1");
    assert.ok(exists(parentOf(at, "/" + at.split("/")[1])), `${p} → ${parentOf(at, "/x")}`);
  }
  for (const p of pages.filter((x) => globSync(`src/app/(public)${x}/page.tsx`.replace(/\[/g, "\\[").replace(/\]/g, "\\]")).length)) {
    const at = p.replace("[kind]", "houses-for-rent").replace(/\[[^\]]+\]/g, "1");
    assert.ok(exists(publicParent(at)), `${p} → ${publicParent(at)}`);
  }
  assert.ok(readFileSync("src/components/NavLinks.tsx", "utf8").includes("goBack(parentOf(path, root))"));
});
