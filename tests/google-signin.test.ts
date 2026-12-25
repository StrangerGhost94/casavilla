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
  const person = await sealPerson({ sub: "1", email: "a@gmail.com", name: "A" });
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
  const a = await add("ann"); await add("boss", { role: "manager" }); await add("sus", { status: "suspended" });
  const g = (n: string, sub = `${n}${tag}`, owned = true) => ({ sub, email: `${n}-${tag}@gmail.com`, name: n, owned });
  assert.deepEqual(await matchGoogle(g("nobody")), { isNew: true });
  assert.deepEqual(await matchGoogle(g("boss")), { error: "office" });
  assert.deepEqual(await matchGoogle(g("sus")), { error: "suspended" });
  assert.deepEqual(await matchGoogle(g("ann", undefined, false)), { error: "password" });
  const m = await matchGoogle(g("ann"));
  assert.ok("user" in m && m.user.id === a.id);
  await db.user.update({ where: { id: a.id }, data: { email: `moved-${tag}@gmail.com` } });
  const again = await matchGoogle(g("ann"));
  assert.ok("user" in again && again.user.id === a.id, "still theirs after their CasaVilla email changes");
  assert.deepEqual(await matchGoogle({ ...g("moved"), sub: `else${tag}` }), { error: "password" });
});
