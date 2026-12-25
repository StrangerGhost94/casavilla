// Adding tenants from Excel: the sheet the app gives out, filled in and read back, checked, and added with the right money.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import bcrypt from "bcryptjs";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => {
  const [imp, billing, controls, integrity, format, { db }] = await Promise.all([
    import("../src/lib/tenant-import"), import("../src/lib/billing"), import("../src/lib/controls"), import("../src/lib/integrity"), import("../src/lib/format"), import("../src/db"),
  ]);
  return { imp, billing, controls, integrity, format, db };
};
const people: number[] = [], phones: string[] = [];
const tag = randomBytes(3).toString("hex");
const newPhone = () => { const p = `+25670${String(1000000 + Math.floor(Math.random() * 8999999))}`; phones.push(p); return p; };
const mk = async (role: "landlord" | "tenant" | "manager", o: object = {}) => {
  const { db } = await load();
  const u = await db.user.create({ data: { name: `Test ${role}`, email: `${randomBytes(5).toString("hex")}@test.invalid`, phone: newPhone(), passwordHash: "x", role, status: "active", ...o } });
  people.push(u.id);
  return u;
};
const homes = async (labels: string[], o: { landlord?: object; name?: string } = {}) => {
  const { db } = await load();
  const landlord = await mk("landlord", o.landlord);
  const property = await db.property.create({ data: { landlordId: landlord.id, name: o.name ?? `Court ${randomBytes(3).toString("hex")}`, type: "Apartments", location: "Test" } });
  const units = [];
  for (const label of labels) units.push(await db.unit.create({ data: { propertyId: property.id, label, rent: 500_000 } }));
  return { landlord, property, units };
};
const blank = { property: "", unit: "", name: "", phone: "", email: "", rent: "", start: "", end: "", dueDay: "", deposit: "", owed: "", ref: "" };
const upload = async (fill: (ws: ExcelJS.Worksheet, col: (h: string) => number) => void) => {
  const { imp } = await load();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await imp.tenantSheet()).buffer as ArrayBuffer);
  const ws = wb.getWorksheet("Tenants")!;
  const heads = (ws.getRow(1).values as string[]);
  fill(ws, (h) => heads.indexOf(h));
  return imp.readSheet(new File([(await wb.xlsx.writeBuffer()) as ArrayBuffer], "tenants.xlsx"));
};

after(async () => {
  if (!enabled) return;
  const { db } = await load();
  const mine = { lease: { landlordId: { in: people } } };
  await db.allocation.deleteMany({ where: { charge: mine } });
  await db.payment.deleteMany({ where: mine });
  await db.charge.deleteMany({ where: mine });
  await db.lease.deleteMany({ where: { landlordId: { in: people } } });
  await db.property.deleteMany({ where: { landlordId: { in: people } } });
  const all = (await db.user.findMany({ where: { phone: { in: phones } }, select: { id: true } })).map((u) => u.id);
  await db.notification.deleteMany({ where: { userId: { in: all } } });
  await db.emailOutbox.deleteMany({ where: { toEmail: { endsWith: "@test.invalid" } } });
  await db.user.updateMany({ where: { id: { in: all } }, data: { status: "suspended" } });
  await db.$disconnect();
});

test("dates are read day first, as people write them here", async () => {
  const { imp } = await load();
  for (const [s, want] of [["05/12/2026", "2026-12-05"], ["2026-12-05", "2026-12-05"], ["1 Jan 2027", "2027-01-01"], ["1st January, 2027", "2027-01-01"], ["1-Feb-2027", "2027-02-01"], ["46388", "2027-01-01"],
    ["31/02/2027", null], ["12/25/2026", null], ["soon", null], ["2027", null]] as const) assert.equal(imp.readDate(s), want, s);
});

t("a filled-in sheet becomes tenants with the right money, once", async () => {
  const { imp, billing, controls, integrity, format, db } = await load();
  const me = await mk("manager"), h = await homes(["A1", "A2", "A3"]);
  const month = format.kampalaToday().slice(0, 7), start = new Date(`${month}-01T00:00:00Z`);
  const p1 = newPhone(), p2 = newPhone(), mail = `${tag}-one@test.invalid`;
  const read = await upload((ws, col) => ws.eachRow((r) => {
    if (r.getCell(col("Property")).value !== h.property.name) return;
    const set = (k: string, v: ExcelJS.CellValue) => { r.getCell(col(k)).value = v; };
    if (r.getCell(col("Unit")).value === "A1") { set("Tenant name", "Aisha  Import"); set("Phone", Number(p1.slice(4))); set("Email", { text: mail, hyperlink: `mailto:${mail}` }); set("Charge rent from", start); set("Deposit held (UGX)", 500000); set("Old rent owed (UGX)", "UGX 150,000/="); }
    if (r.getCell(col("Unit")).value === "A2") { set("Tenant name", "Ben Import"); set("Phone", p2.replace("+256", "0")); set("Monthly rent (UGX)", 650000); set("Charge rent from", start); set("Rent due day", 28); }
  }));
  assert.ok("rows" in read, JSON.stringify(read));
  assert.equal(read.rows.length, 2); // A3 was left empty
  const rows = await imp.checkRows(read.rows);
  assert.deepEqual(rows.map((r) => [r.name, r.status, r.problems]), [["Aisha Import", "ready", []], ["Ben Import", "ready", []]]);
  for (const r of rows) assert.ok("leaseId" in await imp.addTenant(r, me, "test"));

  const lease = await db.lease.findFirstOrThrow({ where: { unitId: h.units[0].id }, include: { tenant: true, charges: { orderBy: { dueDate: "asc" } } } });
  assert.equal(lease.tenant.email, mail);
  assert.equal(lease.landlordId, h.landlord.id);
  const kinds = lease.charges.map((c) => [c.kind, c.period < month && c.kind === "rent" ? "old" : c.period, c.amount, c.paid]);
  assert.ok(kinds.some((k) => k.join() === "deposit,DEPOSIT,500000,500000"));
  assert.ok(kinds.some((k) => k.join() === "rent,old,150000,0"));
  assert.ok(kinds.some((k) => k.join() === `rent,${month},500000,0`));
  const lease2 = await db.lease.findFirstOrThrow({ where: { unitId: h.units[1].id }, include: { tenant: true } });
  assert.equal(lease2.rent, 650_000);
  assert.equal(lease2.tenant.email, null);
  assert.equal((await db.unit.findUniqueOrThrow({ where: { id: h.units[0].id } })).status, "occupied");
  // The deposit is held but nobody handed over cash today, and the books still agree.
  assert.ok(!(await controls.cashFor(format.kampalaToday())).some((p) => p.leaseId === lease.id));
  assert.equal(await db.payment.count({ where: { leaseId: lease.id } }), 0);
  const bad = (await integrity.runChecks()).filter((c) => ["charge-paid", "charge-status", "unit-vacant-with-lease", "lease-landlord"].includes(c.id) && c.samples.some((x) => x.includes(`lease ${lease.id}`)));
  assert.deepEqual(bad, []);
  // At move-out the deposit is there to settle what's owed.
  const owed = await billing.leaseBalance(lease.id);
  const out = await billing.settleLease(lease.id, format.kampalaToday(), true);
  assert.equal(out.depositUsed, Math.min(500_000, owed));

  // Uploading the same sheet again adds nobody twice.
  const again = await imp.checkRows(read.rows);
  assert.equal(again[1].status, "done");
  assert.ok("error" in await imp.addTenant(rows[1], me, "test"));
  assert.equal(await db.user.count({ where: { phone: p2 } }), 1);
});

t("nobody can sign in to an added account until its owner chooses a password", async () => {
  const { imp, db } = await load();
  for (const guess of ["", "none", imp.NO_PASSWORD]) assert.equal(await bcrypt.compare(guess, imp.NO_PASSWORD), false);
  await assert.rejects(db.user.create({ data: { name: "No mail", phone: "+256700000000", passwordHash: "x", role: "landlord" } }), "only tenants may have no email");
  const u = await mk("tenant", { passwordHash: imp.NO_PASSWORD });
  assert.equal(await imp.inviteTenant(u.id), true);
  assert.equal(await imp.inviteTenant((await mk("tenant")).id), false); // already has a password
});

t("mistakes are explained and stop the row", async () => {
  const { imp, format, db } = await load();
  const h = await homes(["B1", "B2", "B3", "B4", "B5", "B6", "B7"]), pending = await homes(["P1"], { landlord: { status: "pending" } });
  const staff = await mk("manager"), known = await mk("tenant", { name: "Grace Known" }), today = format.kampalaToday();
  const short = await db.unit.create({ data: { propertyId: h.property.id, label: "Stay", rent: 0, mode: "short", nightlyRate: 1000 } });
  let n = 1;
  const row = (o: Partial<typeof blank>) => ({ row: ++n, ...blank, property: h.property.name, unit: "B1", name: "New Person", phone: newPhone(), start: today, ...o });
  const why = async (...rows: Partial<typeof blank>[]) => { const [r] = (await imp.checkRows(rows.map(row))).slice(-1); return `${r.status}: ${r.problems.join("; ")}`; };

  assert.match(await why({}), /^ready/);
  assert.match(await why({ unit: "b-1 " }), /^problem.*no unit/); // B1 and "b 1" are different names
  assert.match(await why({ unit: "Z9" }), /no unit called "Z9"/);
  assert.match(await why({ property: "Nowhere" }), /no property called/);
  assert.match(await why({ ref: String(h.units[1].id) }), /unit code belongs to/);
  assert.match(await why({ ref: "999999999" }), /isn't on CasaVilla/);
  assert.match(await why({ unit: short.label }), /short stays/);
  assert.match(await why({ property: pending.property.name, unit: "P1" }), /isn't approved/);
  assert.match(await why({ phone: "12345" }), /isn't a Ugandan phone/);
  assert.match(await why({ email: "nope" }), /isn't an email/);
  assert.match(await why({ email: staff.email! }), /isn't a tenant/);
  assert.match(await why({ email: known.email! }), /different phone number/);
  assert.match(await why({ phone: known.phone, name: "Someone Else" }), /belongs to Grace Known/);
  assert.match(await why({ phone: known.phone, name: "Grace Known" }), /^ready/);
  assert.match(await why({ rent: "about 500" }), /isn't a whole number/);
  assert.match(await why({ deposit: "600000" }), /at most one month/);
  assert.match(await why({ dueDay: "31" }), /1 to 28/);
  assert.match(await why({ start: "" }), /date to charge rent from/);
  assert.match(await why({ start: "2019-01-01" }), /more than a year ago/);
  assert.match(await why({ start: "2099-01-01" }), /3 months from now/);
  assert.match(await why({ end: "2020-01-01" }), /already passed/);
  const same = newPhone();
  assert.match(await why({ phone: same }, { unit: "B2", phone: same }), /same phone number/);
  assert.match(await why({}, {}), /same unit/);
});

t("a file that isn't the sheet is refused in plain words", async () => {
  const { imp } = await load();
  const err = async (f: File) => { const r = await imp.readSheet(f); return "error" in r ? r.error : "read"; };
  assert.match(await err(new File([], "a.xlsx")), /Choose/);
  assert.match(await err(new File(["name,phone"], "a.csv")), /isn't an Excel/);
  assert.match(await err(new File(["PKgarbage"], "a.xlsx")), /couldn't be opened/);
  assert.match(await err(new File([(await imp.tenantSheet()).buffer as ArrayBuffer], "a.xlsx")), /No tenants were filled in/);
});
