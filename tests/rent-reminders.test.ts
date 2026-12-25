// Rent reminders by email and WhatsApp, lease-ending alerts to the office, deposits already held, and photo counts.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.RESEND_API_KEY = "test"; process.env.MAIL_FROM = "CasaVilla <t@test.invalid>"; process.env.REMINDER_EMAILS_PER_DAY = "100000";
// Nothing here may reach the real email service (or any other).
const sent: string[] = []; let busy = false;
globalThis.fetch = (async (_: unknown, i?: { body?: string }) => { if (busy) return new Response("daily quota", { status: 429 }); if (i?.body) sent.push(String(JSON.parse(i.body).to)); return new Response("{}"); }) as unknown as typeof fetch;
const started = new Date();
const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => {
  const [rr, hk, billing, format, imp, cards, { db }] = await Promise.all([
    import("../src/lib/rent-reminders"), import("../src/lib/housekeeping"), import("../src/lib/billing"), import("../src/lib/format"), import("../src/lib/tenant-import"), import("../src/lib/card-photos"), import("../src/db"),
  ]);
  return { rr, hk, billing, format, imp, cards, db };
};
const people: number[] = [], mails: string[] = [], leases: number[] = [], files: number[] = [];
const hex = () => randomBytes(5).toString("hex");
const mk = async (role: "landlord" | "tenant" | "manager", o: object = {}) => {
  const { db } = await load();
  const email = `${hex()}@test.invalid`; mails.push(email);
  const u = await db.user.create({ data: { name: `Rita ${role}`, email, phone: `+25670${Math.floor(1e6 + Math.random() * 8.9e6)}`, passwordHash: "x", role, status: "active", ...o } });
  people.push(u.id);
  return u;
};
/** A tenant who owes 500,000, due `inDays` from today. */
const owing = async (inDays: number, tenantO: object = {}, landlordO: object = {}, endsIn = 300) => {
  const { db, format } = await load();
  const day = (n: number) => new Date(Date.parse(`${format.kampalaToday()}T00:00:00Z`) + n * 86400000);
  const landlord = await mk("landlord", landlordO), tenant = await mk("tenant", tenantO);
  const property = await db.property.create({ data: { landlordId: landlord.id, name: `Court ${hex()}`, type: "Apartments", location: "Test" } });
  const unit = await db.unit.create({ data: { propertyId: property.id, label: "A1", rent: 500_000, status: "occupied" } });
  const lease = await db.lease.create({ data: { unitId: unit.id, tenantId: tenant.id, landlordId: landlord.id, rent: 500_000, startDate: day(-20), endDate: day(endsIn) } });
  const charge = await db.charge.create({ data: { leaseId: lease.id, period: "2020-01", kind: "rent", description: "Rent, test month", amount: 500_000, dueDate: day(inDays) } });
  leases.push(lease.id);
  return { landlord, tenant, property, unit, lease, charge };
};
const noon = () => new Date(`${new Date().toISOString().slice(0, 10)}T09:00:00Z`);
const inbox = async (to: string) => (await load()).db.emailOutbox.findMany({ where: { toEmail: to }, orderBy: { id: "asc" } });

after(async () => {
  if (!enabled) return;
  const { db } = await load();
  await db.marker.deleteMany({ where: { key: { startsWith: "rentmail" }, createdAt: { gte: started } } });
  await db.emailOutbox.deleteMany({ where: { createdAt: { gte: started }, OR: [{ toEmail: { endsWith: "@test.invalid" } }, { toEmail: { endsWith: "@queue.invalid" } }, { subject: { startsWith: "Rent reminder:" } }] } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: people } }, ...leases.flatMap((l) => [{ key: { contains: `-m:${l}#` } }])] } });
  await db.allocation.deleteMany({ where: { charge: { leaseId: { in: leases } } } });
  await db.charge.deleteMany({ where: { leaseId: { in: leases } } });
  await db.lease.deleteMany({ where: { id: { in: leases } } });
  await db.property.deleteMany({ where: { landlordId: { in: people } } });
  await db.file.deleteMany({ where: { id: { in: files } } });
  await db.user.updateMany({ where: { id: { in: people } }, data: { status: "suspended" } });
  await db.$disconnect();
});

t("a tenant is emailed once per stage, in the daytime", async () => {
  const { rr, db } = await load();
  const a = await owing(-4), due = await owing(0), far = await owing(5), paidUp = await owing(-4);
  await db.charge.update({ where: { id: paidUp.charge.id }, data: { paid: 500_000, status: "paid" } });
  await rr.emailRentReminders(new Date(`${noon().toISOString().slice(0, 10)}T20:00:00Z`)); // 11pm
  assert.equal((await inbox(a.tenant.email!)).length, 0);
  await Promise.all([rr.emailRentReminders(noon()), rr.emailRentReminders(noon())]); // two checks at once
  await rr.emailRentReminders(noon());
  const [m, ...more] = await inbox(a.tenant.email!);
  assert.equal(more.length, 0);
  assert.match(m.subject, /UGX 500,000 is overdue/);
  assert.ok(m.html.includes(a.property.name) && !m.html.includes(a.landlord.name)); // owners stay private
  assert.ok(!/Mobile Money/.test(m.html)); // not offered while payments are in test mode
  assert.match((await inbox(due.tenant.email!))[0].subject, /due today/);
  assert.equal((await inbox(far.tenant.email!)).length, 0);
  assert.equal((await inbox(paidUp.tenant.email!)).length, 0);
  assert.match((await rr.lastReminders([a.lease.id])).get(a.lease.id)!, /^Emailed today/);
});

t("people who said no, and tenants the office hasn't invited, aren't emailed", async () => {
  const { rr, imp } = await load();
  const off = await owing(0, { messageOptIn: false }), landlordOff = await owing(0, {}, { remindTenants: false }), fresh = await owing(0, { passwordHash: imp.NO_PASSWORD }), none = await owing(0, { email: null });
  await rr.emailRentReminders(noon());
  for (const x of [off, landlordOff, fresh]) assert.equal((await inbox(x.tenant.email!)).length, 0);
  assert.ok(none.lease.id);
  await imp.inviteTenant(fresh.tenant.id);
  await rr.emailRentReminders(noon());
  const got = await inbox(fresh.tenant.email!);
  assert.equal(got.length, 2);
  assert.match(got[1].html, /\/forgot/);
});

t("reminders stop at the day's limit; the ones due today go first and the rest wait", async () => {
  const { rr } = await load();
  await rr.emailRentReminders(noon()); // clear what other tests left
  const late = await owing(-3), today = await owing(0);
  process.env.REMINDER_EMAILS_PER_DAY = String(await rr.remindersSentToday() + 1);
  await rr.emailRentReminders(noon());
  assert.equal((await inbox(today.tenant.email!)).length, 1);
  assert.equal((await inbox(late.tenant.email!)).length, 0);
  process.env.REMINDER_EMAILS_PER_DAY = "100000";
  await rr.emailRentReminders(noon());
  assert.equal((await inbox(late.tenant.email!)).length, 1);
});

t("two overlapping runs send each email once, and a busy email service isn't a failure", async () => {
  const mail = await import("../src/lib/mail"), to = [1, 2].map((n) => `q${n}-${hex()}@queue.invalid`);
  for (const x of to) await mail.queueEmail({ to: x, subject: "x", html: "x" });
  busy = true;
  await mail.sendQueuedEmails(1000);
  assert.deepEqual((await inbox(to[0])).map((m) => [m.status, m.attempts]), [["queued", 0]]);
  busy = false;
  await Promise.all([mail.sendQueuedEmails(1000), mail.sendQueuedEmails(1000)]);
  assert.deepEqual(sent.filter((x) => to.includes(x)).sort(), [...to].sort());
  assert.equal((await inbox(to[0]))[0].status, "sent");
});

test("the WhatsApp message says what is owed and since when", async () => {
  const { rr } = await load();
  const c = (amount: number, paid: number, due: string) => ({ description: "Rent", amount, paid, dueDate: new Date(`${due}T00:00:00Z`) });
  const msg = (open: ReturnType<typeof c>[]) => rr.whatsappText({ name: "David Mugisha", where: "Mengo Rentals · Room 1", open, today: "2026-12-25" });
  assert.match(msg([c(350_000, 50_000, "2026-12-05"), c(350_000, 0, "2026-11-05"), c(350_000, 0, "2027-01-05")]), /^Hello David, .*Room 1\. UGX 650,000 is overdue, since 5 Nov 2026\./);
  assert.match(msg([c(350_000, 0, "2027-01-05")]), /UGX 350,000 is due on 5 Jan 2027/);
  assert.match(rr.whatsappHref("+256 772 555001", "Hi & bye"), /^https:\/\/wa\.me\/256772555001\?text=Hi%20%26%20bye$/);
});

t("the office is told when a lease is ending; the landlord isn't asked to act", async () => {
  const { hk, db } = await load();
  const m = await mk("manager"), x = await owing(60, {}, {}, 20);
  await hk.runHousekeeping(true);
  const text = async (id: number) => (await db.notification.findMany({ where: { userId: id, message: { contains: x.property.name } } })).map((n) => n.message).join("\n");
  assert.match(await text(m.id), /ends in 20 days\. Renew it or plan/);
  assert.match(await text(x.landlord.id), /CasaVilla will follow up/);
  assert.doesNotMatch(await text(x.landlord.id), /Renew it/);
  assert.match(await text(x.tenant.id), /Contact CasaVilla if you'd like to renew/);
});

t("a deposit already held shows as paid but isn't today's cash", async () => {
  const { billing, db } = await load();
  const { cashFor } = await import("../src/lib/controls");
  const x = await owing(60);
  await db.$transaction((tx) => billing.holdDeposit(tx, x.lease, 400_000));
  await billing.ensureCharges(await db.lease.update({ where: { id: x.lease.id }, data: { deposit: 400_000 } }));
  const dep = await db.charge.findMany({ where: { leaseId: x.lease.id, kind: "deposit" } });
  assert.deepEqual(dep.map((d) => [d.amount, d.paid, d.status]), [[400_000, 400_000, "paid"]]);
  assert.equal((await cashFor((await load()).format.kampalaToday())).filter((p) => p.leaseId === x.lease.id).length, 0);
});

t("a card shows and counts only this home's photos and the shared ones", async () => {
  const { cards, db } = await load();
  const { unitsAsListings } = await import("../src/lib/queries");
  const { staysIn } = await import("../src/lib/seo-areas");
  const x = await owing(60);
  // Its own three photos: a new database (GitHub's) has no uploaded files.
  const f: number[] = [];
  for (const n of ["shared", "A1", "B2"]) f.push((await db.file.create({ data: { name: `${n}.jpg`, mimeType: "image/jpeg", size: 1, data: Buffer.from([0]), isPublic: true } })).id);
  files.push(...f);
  const other = await db.unit.create({ data: { propertyId: x.property.id, label: "B2", rent: 1, mode: "short", nightlyRate: 1000, listed: true } });
  await db.property.update({ where: { id: x.property.id }, data: { photoId: f[0] } });
  await db.propertyPhoto.createMany({ data: [{ propertyId: x.property.id, fileId: f[0], room: "other", label: "shared", isCover: true }, { propertyId: x.property.id, unitId: x.unit.id, fileId: f[1], room: "other", label: "A1" }, { propertyId: x.property.id, unitId: other.id, fileId: f[2], room: "other", label: "B2" }] });
  const [home] = await unitsAsListings([x.unit.id]);
  assert.deepEqual([home.photos, home.slides], [2, [f[0], f[1]]]);
  const stay = (await staysIn(x.property.location, 500)).find((s) => s.id === other.id)!;
  assert.deepEqual(cards.cardSlides(stay.property.photoId, stay.photos, stay.property.photos), [f[0], f[2]]);
  assert.equal(cards.photoCount(stay._count, stay.property._count), 2);
});
