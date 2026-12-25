import { test, after } from "node:test";
import assert from "node:assert/strict";

const route = "/provider/services-test";
const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => ({ ...(await import("../src/db")), ...(await import("../src/lib/app-errors")) });
const clean = async () => (await load()).db.appError.deleteMany({ where: { route } });
after(async () => { if (enabled) { await clean(); await (await load()).db.$disconnect(); } });

t("a page that breaks on a phone shows up in System health, counted, with nothing personal", async () => {
  const { db, recordCrash } = await load();
  await clean();
  const react = (n: number) => `Minified React error #${n}; visit https://react.dev/errors/${n} for the full message or use the non-minified dev environment.`;
  const stack = "Error: x\n    at useMemo (https://casavillaproperties.com/_next/static/chunks/ab12-ff.js:1:2345)";
  await recordCrash(react(310), stack, route);
  await recordCrash(react(310), stack, `${route}?token=secret`);
  await recordCrash(react(418), stack, route);
  await recordCrash("Can't open grace@example.com", "", route);
  const rows = await db.appError.findMany({ where: { route }, orderBy: { message: "asc" } });
  assert.deepEqual(rows.map((r) => [r.message, r.count]), [
    ["On a phone or computer: Can't open [email]", 1],
    ["On a phone or computer: React error #310 (ab12-ff.js:1:2345)", 2],
    ["On a phone or computer: React error #418 (ab12-ff.js:1:2345)", 1],
  ]);
});
