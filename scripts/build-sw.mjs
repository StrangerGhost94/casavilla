// Bundles the offline helper (src/sw/sw.ts) into public/sw.js after `next build`, with the list of files to keep
// on the phone: the offline screens (/offline) and every script, style and font that page needs, plus the
// offline fallback page and images. Run by `npm run build`.
import { build } from "esbuild";
import { readFileSync, existsSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const next = join(root, ".next");
const buildId = readFileSync(join(next, "BUILD_ID"), "utf8").trim();
const assets = new Set();
const add = (f) => { const m = f.match(/static\/(?:chunks|css|media)\/[^"'\\\s)]+?\.(?:js|css|woff2?)/); if (m) assets.add("/_next/" + m[0]); };

// What Next says the page needs…
const app = JSON.parse(readFileSync(join(next, "app-build-manifest.json"), "utf8"));
const page = app.pages["/offline/page"];
if (!page) throw new Error("build-sw: /offline/page not in app-build-manifest.json");
page.forEach(add);
const bm = JSON.parse(readFileSync(join(next, "build-manifest.json"), "utf8"));
[...(bm.rootMainFiles ?? []), ...(bm.polyfillFiles ?? [])].forEach(add);
// …and anything named in the prerendered page itself (chunks named only in its embedded data, fonts in the CSS).
for (const f of ["offline.html", "offline.rsc"]) {
  const p = join(next, "server/app", f);
  if (existsSync(p)) for (const m of readFileSync(p, "utf8").matchAll(/static\/(?:chunks|css|media)\/[^"'\\\s)]+?\.(?:js|css|woff2?)/g)) add(m[0]);
}
for (const a of [...assets].filter((a) => a.endsWith(".css"))) {
  const p = join(next, a.replace("/_next/", ""));
  if (existsSync(p)) for (const m of readFileSync(p, "utf8").matchAll(/\/_next\/(static\/media\/[^"'\\\s)]+?\.woff2)/g)) add(m[1]);
}
const missing = [...assets].filter((a) => !existsSync(join(next, a.replace("/_next/", ""))));
if (missing.length) throw new Error("build-sw: missing " + missing.join(", "));

const rev = (p) => createHash("md5").update(readFileSync(join(root, "public", p))).digest("hex").slice(0, 12);
const files = ["/offline.html", "/launch-720.webp", "/logo-480.webp", "/logo-light-480.webp", "/icons/icon-192.png", "/icons/apple-touch-icon.png"];
const precache = [
  { url: "/offline", revision: buildId },
  { url: "/app", revision: createHash("md5").update(readFileSync(join(next, "server/app/app.body"))).digest("hex").slice(0, 12) }, // the launch screen: drawn from the phone, at once
  ...files.map((url) => ({ url, revision: rev(url) })),
  ...[...assets].sort().map((url) => ({ url, revision: null })), // content-hashed names
];

await build({
  entryPoints: [join(root, "src/sw/sw.ts")], outfile: join(root, "public/sw.js"), bundle: true, format: "iife",
  minify: true, target: "es2020", define: { __PRECACHE__: JSON.stringify(precache), "process.env.NODE_ENV": '"production"' },
  banner: { js: `// CasaVilla offline helper — generated from src/sw/sw.ts by scripts/build-sw.mjs (build ${buildId}). Do not edit.` },
  legalComments: "none",
});
const kb = Math.round(statSync(join(root, "public/sw.js")).size / 1024);
console.log(`build-sw: public/sw.js ${kb} KB, ${precache.length} files kept for offline`);
