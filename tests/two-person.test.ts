// New landlords need two super admins, and important alerts reach Telegram (a stand-in one: nothing leaves this computer).
import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const enabled = !!process.env.DATABASE_URL && !!process.env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
const load = async () => {
  const [approvals, telegram, notify, { db }] = await Promise.all([import("../src/lib/approvals"), import("../src/lib/telegram"), import("../src/lib/notify"), import("../src/db")]);
  return { approvals, telegram, notify, db };
};
const people: number[] = [];
const mk = async (role: "landlord" | "manager" | "provider", o: object = {}) => {
  const { db } = await load();
  const u = await db.user.create({ data: { name: `Test ${role}`, email: `${randomBytes(5).toString("hex")}@test.invalid`, phone: "+256700000000", passwordHash: "x", role, status: role === "landlord" ? "pending" : "active", superAdmin: role === "manager", ...o } });
  people.push(u.id);
  return u;
};
const ask = async (me: Awaited<ReturnType<typeof mk>>, l: { id: number; name: string }, from: "pending" | "suspended" = "pending") => {
  const { approvals } = await load();
  return approvals.requestApproval(me, { kind: "landlord", entity: "user", entityId: l.id, summary: `New landlord ${l.name}, commission 10%`, payload: { landlordId: l.id, commissionPct: 10, from, checklist: ["Saw ID"] }, reason: "ID checked" });
};

type Sent = { method: string; body: { chat_id?: string; text?: string; secret_token?: string; url?: string; disable_notification?: boolean } };
const sent: Sent[] = [];
const until = async (done: () => boolean) => { for (let i = 0; i < 60 && !done(); i++) await new Promise((r) => setTimeout(r, 50)); assert.ok(done(), "nothing arrived"); };
let answer: (method: string) => { status: number; json: object } = () => ({ status: 200, json: { ok: true, result: { username: "cv_test_bot" } } });
const realFetch = globalThis.fetch, realToken = process.env.TELEGRAM_BOT_TOKEN;
before(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123:TEST";
  globalThis.fetch = (async (url: string, init: { body: string }) => {
    assert.ok(String(url).startsWith("https://api.telegram.org/bot123:TEST/"));
    const method = String(url).split("/").pop()!;
    sent.push({ method, body: JSON.parse(init.body) });
    const a = answer(method);
    return new Response(JSON.stringify(a.json), { status: a.status });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  if (realToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = realToken;
  if (!enabled) return;
  const { db } = await load();
  await db.approvalRequest.deleteMany({ where: { requestedById: { in: people } } });
  await db.telegramLink.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.user.updateMany({ where: { id: { in: people } }, data: { status: "suspended", superAdmin: false } });
  await db.$disconnect();
});

t("a new landlord opens only when a different super admin approves", async () => {
  const { approvals, db } = await load();
  const [a, b, l] = [await mk("manager"), await mk("manager"), await mk("landlord")];
  const r = await ask(a, l);
  assert.ok(r.ok);
  const now = () => db.user.findUniqueOrThrow({ where: { id: l.id } });
  assert.equal((await now()).status, "pending", "one signature changes nothing");
  assert.equal((await ask(b, l)).ok, false, "only one open request per landlord");
  assert.match((await approvals.decide(r.id, a, true, "me again"))!, /can't approve your own/);
  assert.equal((await now()).status, "pending");
  assert.equal(await approvals.decide(r.id, b, true, "checked"), null);
  const done = await now();
  assert.deepEqual([done.status, done.commissionPct, !!done.approvedAt, !!done.landlordCode], ["active", 10, true, true]);
  assert.match((await approvals.decide(r.id, b, true, "twice"))!, /already dealt with/);
});

t("turning a landlord down leaves them waiting", async () => {
  const { approvals, db } = await load();
  const [a, b, l] = [await mk("manager"), await mk("manager"), await mk("landlord")];
  const r = await ask(a, l);
  assert.ok(r.ok);
  assert.equal(await approvals.decide(r.id, b, false, "no agreement"), null);
  const u = await db.user.findUniqueOrThrow({ where: { id: l.id } });
  assert.deepEqual([u.status, u.approvedAt], ["pending", null]);
});

t("an old request can't open an account that changed since, or one asked for by someone who has left", async () => {
  const { approvals, db } = await load();
  const [a, b, l, m] = [await mk("manager"), await mk("manager"), await mk("landlord"), await mk("landlord")];
  const r = await ask(a, l), r2 = await ask(a, m);
  assert.ok(r.ok && r2.ok);
  await db.user.update({ where: { id: l.id }, data: { status: "suspended" } });
  assert.match((await approvals.decide(r.id, b, true, "ok"))!, /changed since/);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: l.id } })).status, "suspended");
  await db.user.update({ where: { id: a.id }, data: { superAdmin: false } });
  assert.match((await approvals.decide(r2.id, b, true, "ok"))!, /no longer a super admin/);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: m.id } })).status, "pending");
});

t("connecting Telegram: a code works once, in a private chat, before it expires", async () => {
  const { telegram, db } = await load();
  const a = await mk("manager"), chat = `t${a.id}`;
  const code = async () => new URL(await telegram.connectLink(a.id)).searchParams.get("start")!;
  const linked = async () => (await db.telegramLink.findUnique({ where: { userId: a.id } }))?.chatId ?? null;
  const first = await code();
  const hook = sent.find((s) => s.method === "setWebhook")!;
  assert.ok(hook.body.url!.endsWith("/api/telegram") && hook.body.secret_token === telegram.webhookSecret());
  assert.equal(await telegram.handleMessage(chat, false, `/start ${first}`), null, "groups are ignored");
  assert.match((await telegram.handleMessage(chat, true, "/start wrong-code"))!, /expired/);
  await db.telegramLink.update({ where: { userId: a.id }, data: { codeExpires: new Date(Date.now() - 1000) } });
  assert.match((await telegram.handleMessage(chat, true, `/start ${first}`))!, /expired/);
  assert.equal(await linked(), null);
  const second = await code();
  assert.match((await telegram.handleMessage(chat, true, `/start ${second}`))!, /you're connected/);
  assert.equal(await linked(), chat);
  assert.match((await telegram.handleMessage("someone-else", true, `/start ${second}`))!, /expired/);
  assert.equal(await linked(), chat);
  await telegram.handleMessage(chat, true, "/stop");
  assert.equal(await linked(), null);
});

t("a super admin gets every notification, staff only urgent ones, without phone numbers or emails, and it stops when blocked", async () => {
  const { telegram, notify, db } = await load();
  const a = await mk("manager"), chat = `t${a.id}`;
  await db.telegramLink.create({ data: { userId: a.id, chatId: chat, connectedAt: new Date() } });
  const mine = () => sent.filter((s) => s.method === "sendMessage" && s.body.chat_id === chat).map((s) => s.body.text);
  await notify.notify(a.id, "Routine thing", "/x");
  await notify.notify(a.id, "Request from Ann (+256 772 123 456, ann@mail.com), budget UGX 85,000,000", "/x", { important: true });
  await until(() => mine().length === 2);
  assert.deepEqual(mine(), ["Routine thing", "Request from Ann ([phone], [email]), budget UGX 85,000,000"]);
  const quiet = sent.filter((s) => s.method === "sendMessage" && s.body.chat_id === chat).map((s) => !!s.body.disable_notification);
  assert.deepEqual(quiet, [true, false], "routine ones make no sound");
  await db.user.update({ where: { id: a.id }, data: { superAdmin: false } });
  await notify.notify(a.id, "Routine for staff", "/x");
  await notify.notify(a.id, "Urgent for staff", "/x", { important: true });
  await until(() => mine().includes("Urgent for staff"));
  assert.ok(!mine().includes("Routine for staff"));
  await db.user.update({ where: { id: a.id }, data: { superAdmin: true } });
  answer = () => ({ status: 403, json: { ok: false, description: "bot was blocked by the user" } });
  assert.equal(await telegram.sendTelegram(a.id, "blocked"), false);
  answer = () => ({ status: 200, json: { ok: true, result: {} } });
  assert.equal(await db.telegramLink.findUnique({ where: { userId: a.id } }), null);
});

t("an approved provider can connect Telegram and gets only their own alerts; others can't", async () => {
  const { telegram, notify, db } = await load();
  const a = await mk("provider", { superAdmin: false }), waiting = await mk("provider", { superAdmin: false, status: "pending" }), owner = await mk("landlord", { status: "active" });
  const start = async (u: { id: number }) => telegram.handleMessage(`t${u.id}`, true, `/start ${new URL(await telegram.connectLink(u.id)).searchParams.get("start")}`);
  assert.match((await start(a))!, /New bookings, orders and job updates/);
  for (const u of [waiting, owner]) assert.match((await start(u))!, /expired/);
  await notify.notify(a.id, "New booking from Ann: Plumbing", "/x", { important: true });
  await notify.notify(owner.id, "Not theirs", "/x", { important: true });
  await new Promise((r) => setTimeout(r, 300));
  const got = (u: { id: number }) => sent.filter((s) => s.method === "sendMessage" && s.body.chat_id === `t${u.id}`).map((s) => s.body.text);
  assert.deepEqual([got(a), got(owner)], [["New booking from Ann: Plumbing"], []]);
  await db.user.update({ where: { id: a.id }, data: { status: "suspended" } });
  assert.equal(await telegram.sendTelegram(a.id, "after leaving"), false);
});

t("signing in from an alert goes to the real page, never the alert's own address", async () => {
  const { db } = await load();
  const { afterSignIn } = await import("../src/lib/open-notification");
  const [a, b] = [await mk("manager"), await mk("manager")];
  const n = await db.notification.create({ data: { userId: a.id, message: "x", link: "/manager/approvals" } });
  assert.equal(await afterSignIn(`/notifications/${n.id}`, b.id), "/notifications", "someone else's alert isn't followed");
  assert.equal((await db.notification.findUniqueOrThrow({ where: { id: n.id } })).read, false);
  assert.equal(await afterSignIn(`/notifications/${n.id}`, a.id), "/manager/approvals");
  assert.equal((await db.notification.findUniqueOrThrow({ where: { id: n.id } })).read, true);
  assert.equal(await afterSignIn("/manager/people/3", a.id), "/manager/people/3");
  assert.equal(await afterSignIn("//evil.example", a.id), "");
});

test("contact details are masked but money and receipt numbers are not", async () => {
  const { maskContacts } = await import("../src/lib/telegram");
  assert.equal(maskContacts("0772123456 / +256772123456 / 0772 123 456"), "[phone] / [phone] / [phone]");
  assert.equal(maskContacts("Reverse UGX 1,200,000 (receipt CV-2026-000123)"), "Reverse UGX 1,200,000 (receipt CV-2026-000123)");
});

t("a new super admin needs two super admins, and only the first one ever may add one alone", async () => {
  const { approvals, db } = await load();
  const [a, b] = [await mk("manager"), await mk("manager")];
  const x = await mk("manager", { superAdmin: false });
  const now = () => db.user.findUniqueOrThrow({ where: { id: x.id } });
  assert.deepEqual(await approvals.askForSuperAdmin(a, x, "joining as director"), { done: "asked" });
  assert.equal((await now()).superAdmin, false, "one signature changes nothing");
  assert.ok("error" in (await approvals.askForSuperAdmin(b, x, "me too")), "only one open request per person");
  const r = await db.approvalRequest.findFirstOrThrow({ where: { kind: "super_admin", entityId: x.id, status: "pending" } });
  assert.match((await approvals.decide(r.id, a, true, "me again"))!, /can't approve your own/);
  assert.equal(await approvals.decide(r.id, b, true, "known to me"), null);
  assert.equal((await now()).superAdmin, true);

  // Bringing back a suspended super admin takes two as well.
  await db.user.update({ where: { id: x.id }, data: { status: "suspended" } });
  assert.deepEqual(await approvals.askForSuperAdmin(a, x, "back from leave", true), { done: "asked" });
  const r2 = await db.approvalRequest.findFirstOrThrow({ where: { kind: "super_admin", entityId: x.id, status: "pending" } });
  assert.equal((await now()).status, "suspended");
  // The person who asked must still be a super admin when it goes through.
  await db.user.update({ where: { id: a.id }, data: { superAdmin: false } });
  assert.match((await approvals.decide(r2.id, b, true, "fine"))!, /no longer a super admin/);
  await db.user.update({ where: { id: a.id }, data: { superAdmin: true } });
  assert.equal(await approvals.decide(r2.id, b, true, "fine"), null);
  assert.equal((await now()).status, "active");

  // Removing the other super admins doesn't let the last one pick a new "second" person alone.
  const y = await mk("manager", { superAdmin: false });
  const all = await db.user.findMany({ where: { role: "manager", superAdmin: true, status: "active", id: { not: a.id } }, select: { id: true } });
  await db.user.updateMany({ where: { id: { in: all.map((u) => u.id) } }, data: { status: "suspended" } });
  try {
    assert.match((await approvals.askForSuperAdmin(a, y, "quietly") as { error: string }).error, /needs two super admins/);
    assert.deepEqual(await approvals.askForSuperAdmin(a, x, "bring them back", true), { done: "alone" });
  } finally {
    await db.user.updateMany({ where: { id: { in: all.map((u) => u.id) } }, data: { status: "active" } });
  }
});

t("the morning summary goes once a day, in the morning, to connected super admins", async () => {
  const { db } = await load();
  const { morningSummaries, morningText } = await import("../src/lib/morning");
  const { officeTodos } = await import("../src/lib/office-todos");
  const a = await mk("manager"), chat = randomBytes(6).toString("hex");
  await db.telegramLink.create({ data: { userId: a.id, chatId: chat, connectedAt: new Date() } });
  const mine = () => sent.filter((x) => x.method === "sendMessage" && x.body.chat_id === chat);
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Kampala" });
  const at = (h: string) => new Date(`${day}T${h}:05:00+03:00`);
  await morningSummaries(at("06")); await morningSummaries(at("12"));
  assert.equal(mine().length, 0, "not before 7 or in the afternoon");
  answer = () => ({ status: 400, json: { ok: false, description: "nope" } });
  await morningSummaries(at("07"));
  answer = () => ({ status: 200, json: { ok: true, result: {} } });
  const before = mine().length;
  await morningSummaries(at("08")); await morningSummaries(at("09"));
  assert.equal(mine().length, before + 1, "a failed one is tried again, a sent one isn't repeated");
  const text = await morningText(await officeTodos(a));
  for (const w of ["Received yesterday: UGX", "Received this month: UGX", "Late:", "Open repairs:", "To do"]) assert.ok(text.includes(w), w);
  assert.ok(text.length < 4000, "fits in one message");
  await db.marker.deleteMany({ where: { key: { startsWith: "morning:" } } });
});

t("a burst of notifications becomes one message, with nothing lost", async () => {
  const { notify, db } = await load();
  const a = await mk("manager"), chat = randomBytes(6).toString("hex");
  await db.telegramLink.create({ data: { userId: a.id, chatId: chat, connectedAt: new Date() } });
  const mine = () => sent.filter((x) => x.method === "sendMessage" && x.body.chat_id === chat).map((x) => x.body.text!);
  await notify.notifyAll(Array.from({ length: 40 }, (_, i) => ({ userId: a.id, message: `Update number ${i}.`, link: "/x" })));
  await until(() => mine().length > 0);
  assert.equal(mine().length, 1);
  assert.match(mine()[0], /^40 updates/);
  for (let i = 0; i < 40; i++) assert.ok(mine()[0].includes(`Update number ${i}.`));
});

t("new to-dos reach staff and super admins once, and staff are told what waits for a super admin", async () => {
  const { db } = await load();
  const { todoAlerts } = await import("../src/lib/todo-alerts");
  const [boss, asker, staff, l] = [await mk("manager"), await mk("manager"), await mk("manager", { superAdmin: false }), await mk("landlord", { status: "suspended" })];
  const chats = new Map([[boss.id, randomBytes(6).toString("hex")], [staff.id, randomBytes(6).toString("hex")]]);
  for (const [userId, chatId] of chats) await db.telegramLink.create({ data: { userId, chatId, connectedAt: new Date() } });
  const got = (u: { id: number }) => sent.filter((x) => x.method === "sendMessage" && x.body.chat_id === chats.get(u.id)).map((x) => x.body.text!);
  // Its own day far ahead, a new 5 minutes each time, so nothing else in the database is in the way.
  let mins = 0;
  const at = (h: string) => new Date(Date.parse(`2031-03-04T${h}:00:00+03:00`) + 5 * 60_000 * mins++);
  try {
    await todoAlerts(at("22")); await todoAlerts(at("05"));
    assert.deepEqual([got(boss), got(staff)], [[], []], "not at night");
    await todoAlerts(at("14"));
    assert.equal(got(boss).length + got(staff).length, 2, "the whole list once, on connecting");
    await todoAlerts(at("14"));
    assert.equal(got(boss).length + got(staff).length, 2, "silent when nothing is new");
    await ask(asker, l, "suspended");
    const when = at("14");
    await Promise.all([todoAlerts(when), todoAlerts(when)]);
    assert.match(got(boss).at(-1)!, /^New to do[\s\S]*Requests waiting for your approval/);
    assert.match(got(staff).at(-1)!, /^New to do[\s\S]*Remind a super admin[\s\S]*Approvals for them to sign/);
    assert.ok(!got(staff).at(-1)!.includes(l.name), "how many, not who");
    assert.deepEqual([got(boss).length, got(staff).length], [2, 2], "two copies of the app send one");
    // Telegram down: tried again, not lost.
    await db.telegramLink.update({ where: { userId: staff.id }, data: { todoSeen: {} } });
    answer = () => ({ status: 400, json: { ok: false, description: "nope" } });
    await todoAlerts(at("14"));
    answer = () => ({ status: 200, json: { ok: true, result: {} } });
    const n = got(staff).length;
    await todoAlerts(at("14")); await todoAlerts(at("14"));
    assert.equal(got(staff).length, n + 1);
  } finally {
    await db.marker.deleteMany({ where: { OR: [{ key: { startsWith: "todo:" } }, { key: { startsWith: "morning:" } }] } });
  }
});

test("the to-do message lists only what grew", async () => {
  const { newTodos, todoList } = await import("../src/lib/todo-text");
  const row = (key: string, count: number, group = "People") => ({ key, count, group, label: key });
  assert.equal(newTodos([row("a", 2), row("b", 0)], { a: 2, b: 1 }), null);
  assert.equal(newTodos([row("a", 3), row("b", 1, "Money"), row("c", 4)], { a: 2, c: 4 }), "New to do\n\nPeople\n• a: 3 (1 new)\n\nMoney\n• b: 1\n\nStill waiting from before: 1 other thing.");
  assert.equal(todoList([row("a", 0)]), "To do: nothing is waiting.");
});
