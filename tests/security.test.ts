import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { safePath } from "../src/lib/safe-next";
import { allow } from "../src/lib/throttle";
import { authSecret, signSession, verifySession } from "../src/lib/session";
import { maskError } from "../src/lib/app-errors";
import { normaliseUpload } from "../src/lib/images";
import { remember } from "../src/lib/remember";

test("after signing in, people only go to pages on this site", () => {
  for (const ok of ["/", "/tenant/rent", "/listings/3-nice?x=1#y"]) assert.equal(safePath(ok), ok);
  for (const bad of ["//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "https://evil.com", "javascript:alert(1)", "", null, undefined, 5]) assert.equal(safePath(bad), "", String(bad));
});

test("public forms: allowed up to the limit, counted per key", () => {
  for (let i = 0; i < 3; i++) assert.equal(allow("t:a", 3, 10), true);
  assert.equal(allow("t:a", 3, 10), false);
  assert.equal(allow("t:b", 3, 10), true);
});

test("the live site refuses to sign sessions without a proper secret", async () => {
  const env = process.env as Record<string, string | undefined>;
  const was = { s: env.AUTH_SECRET, n: env.NODE_ENV };
  try {
    env.NODE_ENV = "production"; delete env.AUTH_SECRET;
    assert.throws(authSecret);
    await assert.rejects(() => verifySession("anything"));
    env.AUTH_SECRET = "short"; assert.throws(authSecret);
    env.AUTH_SECRET = "x".repeat(40);
    const s = await verifySession(await signSession({ uid: 7, role: "tenant" }));
    assert.equal(s?.uid, 7);
    assert.ok(Math.abs(Date.now() / 1000 - s!.issuedAt) < 5);
    env.AUTH_SECRET = "y".repeat(40);
    assert.equal(await verifySession(await (async () => { env.AUTH_SECRET = "x".repeat(40); const t = await signSession({ uid: 7, role: "tenant" }); env.AUTH_SECRET = "y".repeat(40); return t; })()), null);
  } finally { if (was.s === undefined) delete env.AUTH_SECRET; else env.AUTH_SECRET = was.s; if (was.n === undefined) delete env.NODE_ENV; else env.NODE_ENV = was.n; }
});

test("saved errors hold no personal details", () => {
  const m = maskError('Failed for grace@example.com, +256 772 123 456: value "Grace N" at row 12');
  assert.ok(!/grace|772|Grace/.test(m), m);
  assert.match(m, /row 12/);
});

test("uploaded photos never keep where they were taken", async () => {
  // Tiny and already well compressed, so the re-made copy is bigger: the case that used to keep the original.
  const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#888" } })
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "0/1 20/1 0/1" } }).jpeg({ quality: 10, mozjpeg: true }).toBuffer();
  assert.ok((await sharp(photo).metadata()).exif);
  const out = await normaliseUpload(photo, "image/jpeg");
  assert.equal((await sharp(out!.data).metadata()).exif, undefined);
});

test("a file that only claims to be a photo is refused", async () => {
  assert.equal(await normaliseUpload(Buffer.from("<html><script>alert(1)</script></html>"), "image/png"), null);
});

test("shared answers: one load for many askers, failures aren't kept", async () => {
  let n = 0;
  const load = async () => ++n;
  assert.deepEqual(await Promise.all([remember("k", 60, load), remember("k", 60, load)]), [1, 1]);
  await assert.rejects(() => remember("f", 60, async () => { throw new Error("no"); }));
  assert.equal(await remember("f", 60, async () => "ok"), "ok");
});
