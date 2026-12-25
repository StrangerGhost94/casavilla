// "Continue with Google", with a stand-in for Google's signing key (nothing leaves this computer).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

const env = process.env as Record<string, string | undefined>;
env.GOOGLE_CLIENT_ID = "test-client"; env.GOOGLE_CLIENT_SECRET = "test-secret";
const tag = randomBytes(5).toString("hex");
const enabled = !!env.DATABASE_URL && !!env.GEO_DB_TESTS;
const t = enabled ? test : test.skip;
after(async () => {
  if (!enabled) return;
  const { db } = await import("../src/db");
  // Anyone in the audit trail has to stay (it can't be changed), so only the others are tidied away.
  await db.user.deleteMany({ where: { email: { contains: tag }, audits: { none: {} } } });
  await db.$disconnect();
});

test("only a genuine, fresh answer from Google for this app is accepted", async () => {
  const { readIdToken } = await import("../src/lib/google");
  const good = await generateKeyPair("RS256"), other = await generateKeyPair("RS256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(good.publicKey)), alg: "RS256" }] });
  const make = (o: Record<string, unknown> = {}, k = good.privateKey, exp = "5m") => new SignJWT({ iss: "https://accounts.google.com", aud: "test-client", sub: "1", nonce: "n", email: "Grace@Gmail.com", email_verified: true, name: "Grace", ...o }).setProtectedHeader({ alg: "RS256" }).setIssuedAt().setExpirationTime(exp).sign(k);
  assert.deepEqual(await readIdToken(await make(), "n", jwks), { sub: "1", email: "grace@gmail.com", name: "Grace", owned: true });
  assert.equal((await readIdToken(await make({ email: "g@yahoo.com" }), "n", jwks)).owned, false);
  assert.equal((await readIdToken(await make({ email: "g@firm.ug", hd: "firm.ug" }), "n", jwks)).owned, true);
  for (const [why, tok] of [["other app", await make({ aud: "x" })], ["other issuer", await make({ iss: "https://evil.com" })], ["replayed", await make({ nonce: "z" })], ["unconfirmed email", await make({ email_verified: false })], ["wrong key", await make({}, other.privateKey)], ["expired", await make({}, good.privateKey, "-5m")]] as const)
    await assert.rejects(readIdToken(tok, "n", jwks), why);
});

test("the trip and sign-up cookies can't stand in for each other or for a session", async () => {
  const { startTrip, readTrip, sealPerson, readPerson } = await import("../src/lib/google");
  const { verifySession, signSession } = await import("../src/lib/session");
  const { url, cookie } = await startTrip("/tenant/rent");
  const trip = await readTrip(cookie);
  assert.equal(trip?.next, "/tenant/rent");
  const q = new URL(url).searchParams;
  assert.equal(q.get("state"), trip?.state);
  assert.equal(q.get("scope"), "openid email profile");
  assert.ok(!url.includes(trip!.verifier) && !url.includes("test-secret"));
  const person = await sealPerson({ sub: "1", email: "a@gmail.com", name: "A", owned: true });
  assert.equal((await readPerson(person))?.email, "a@gmail.com");
  assert.equal(await readPerson(cookie), null);
  assert.equal(await readTrip(person), null);
  assert.equal(await readPerson(await signSession({ uid: 1, role: "tenant" })), null);
  for (const c of [cookie, person]) assert.equal(await verifySession(c), null);
});

test("the choice made before Google comes back with them, and nothing made up gets through", async () => {
  const { startTrip, readTrip, signupChoice } = await import("../src/lib/google");
  const back = async (role?: string, code?: string) => { const x = await readTrip((await startTrip("", signupChoice(role, code))).cookie); return [x?.role, x?.code]; };
  assert.deepEqual(await back("agent"), ["agent", ""]);
  assert.deepEqual(await back("tenant", "CV-7K2M9P"), ["tenant", "CV-7K2M9P"]);
  assert.deepEqual(await back("manager", "x&role=manager"), ["", "xrolemanager"]);
  assert.deepEqual(await back(), ["", ""]);
});

t("Google opens the right account, and never an office, suspended or doubtful one", async () => {
  const { db } = await import("../src/db");
  const { matchGoogle } = await import("../src/lib/google-account");
  const add = (n: string, x: object = {}) => db.user.create({ data: { name: n, email: `${n}-${tag}@gmail.com`, phone: "+256700000000", passwordHash: "none", role: "tenant", ...x } });
  const a = await add("ann"), boss = await add("boss", { role: "manager" }), sus = await add("sus", { status: "suspended" });
  const g = (n: string, sub = `${n}${tag}`, owned = true) => ({ sub, email: `${n}-${tag}@gmail.com`, name: n, owned });
  assert.deepEqual(await matchGoogle(g("nobody")), { isNew: true });
  assert.deepEqual(await matchGoogle(g("boss")), { error: "office", refused: boss.id });
  assert.deepEqual(await matchGoogle(g("sus")), { error: "suspended", refused: sus.id });
  assert.deepEqual(await matchGoogle(g("ann", undefined, false)), { error: "connect" });
  const m = await matchGoogle(g("ann"));
  assert.ok("user" in m && m.user.id === a.id);
  await db.user.update({ where: { id: a.id }, data: { email: `moved-${tag}@gmail.com` } });
  const again = await matchGoogle(g("ann"));
  assert.ok("user" in again && again.user.id === a.id, "still theirs after their CasaVilla email changes");
  assert.deepEqual(await matchGoogle({ ...g("moved"), sub: `else${tag}` }), { error: "other" });
});

test("the same mailbox is recognised however it was typed", async () => {
  const { emailKey } = await import("../src/lib/email-key");
  for (const e of ["Jane.Doe@gmail.com", " janedoe@GMAIL.com", "j.a.n.e.doe@googlemail.com"]) assert.equal(emailKey(e), "janedoe@gmail.com");
  assert.equal(emailKey("Jane.Doe@Yahoo.com"), "jane.doe@yahoo.com", "dots matter everywhere else");
  assert.notEqual(emailKey("jane+agent@gmail.com"), emailKey("jane@gmail.com"));
});

test("Google isn't tried inside other apps' browsers, and still is in Chrome, Safari and our own Android app", async () => {
  const { insideAnotherApp } = await import("../src/lib/google");
  for (const ua of ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0", "Mozilla/5.0 (Linux; Android 14; SM-A155F; wv) AppleWebKit/537.36 Version/4.0 Chrome/130.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0]"]) assert.ok(insideAnotherApp(ua));
  for (const ua of ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"]) assert.ok(!insideAnotherApp(ua));
});

t("one mailbox can't have two accounts, whatever the role", async () => {
  const { db } = await import("../src/db");
  const { emailKey } = await import("../src/lib/email-key");
  const { userByEmail } = await import("../src/lib/user-email");
  const { matchGoogle } = await import("../src/lib/google-account");
  const make = (email: string, role: "tenant" | "agent") => db.user.create({ data: { name: "Dot", email, phone: "+256700000000", passwordHash: "none", role } });
  const a = await make(`do.t.${tag}@gmail.com`, "tenant");
  await assert.rejects(make(`dot${tag}@gmail.com`, "agent"));
  await assert.rejects(make(`Do.T.${tag}@Gmail.com`, "agent"));
  assert.equal((await userByEmail(`DOT${tag}@googlemail.com`))?.id, a.id);
  const m = await matchGoogle({ sub: `dot${tag}`, email: `dot${tag}@gmail.com`, name: "Dot", owned: true });
  assert.ok("user" in m && m.user.id === a.id && m.user.role === "tenant", "Google opens the tenant account they already have");
  for (const e of [" A.B@Gmail.com", "a.b@yahoo.com", "x.y+z@googlemail.com"]) {
    const [r] = await db.$queryRaw<{ k: string }[]>`SELECT "email_key"(${e}) AS k`;
    assert.equal(r.k, emailKey(e), "the database and the app agree");
  }
});

t("a Google account connects to one CasaVilla account only, and never to an office one", async () => {
  const { db } = await import("../src/db");
  const { connectGoogle } = await import("../src/lib/google-account");
  const add = (n: string, role: "tenant" | "manager" = "tenant") => db.user.create({ data: { name: n, email: `${n}-${tag}@yahoo.com`, phone: "+256700000000", passwordHash: "none", role } });
  const a = await add("c1"), b = await add("c2"), boss = await add("c3", "manager");
  assert.equal(await connectGoogle(a, `y${tag}`, "test"), true);
  assert.equal(await connectGoogle(a, `y${tag}`, "test"), true, "again changes nothing");
  assert.equal(await connectGoogle(a, `z${tag}`, "test"), false, "already has another");
  assert.equal(await connectGoogle(b, `y${tag}`, "test"), false, "taken");
  assert.equal(await connectGoogle(boss, `x${tag}`, "test"), false);
});
