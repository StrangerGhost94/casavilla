import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/db";
import { SITE } from "./seo";
import { type SitePage, sitePages } from "./site-pages";

/** Not a secret: the same text is public at /<key>.txt, which is how the search engines know the list came from this site. */
export const INDEXNOW_KEY = "6a879fba378693dcfb2ed3c0fd6e77dc";

const mark = (p: SitePage) => `indexnow:${createHash("sha256").update(`${p.url}|${p.lastModified?.toISOString() ?? ""}`).digest("hex").slice(0, 40)}`;

/**
 * Tells Bing and the other IndexNow search engines about new and changed pages, once a day. (Google doesn't take part: it
 * reads the sitemap.) Only the live site does this, and only addresses that are already in the public sitemap are sent.
 */
export async function tellSearchEngines(send: typeof fetch = fetch, live = process.env.NODE_ENV === "production" && /^https:/.test(process.env.APP_URL ?? "")) {
  if (!live) return 0;
  const day = await db.marker.createMany({ data: [{ key: `indexnow-day:${new Date().toISOString().slice(0, 10)}` }], skipDuplicates: true });
  if (!day.count) return 0;
  const pages = (await sitePages()).map((p) => ({ url: p.url, key: mark(p) }));
  const told = new Set((await db.marker.findMany({ where: { key: { in: pages.map((p) => p.key) } }, select: { key: true } })).map((m) => m.key));
  const fresh = pages.filter((p) => !told.has(p.key)).slice(0, 10_000);
  if (!fresh.length) return 0;
  const res = await send("https://api.indexnow.org/indexnow", {
    method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ host: new URL(SITE).host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: fresh.map((p) => p.url) }),
  });
  if (!res.ok) throw new Error(`IndexNow answered ${res.status}`); // tried again tomorrow
  await db.marker.createMany({ data: fresh.map((p) => ({ key: p.key })), skipDuplicates: true });
  return fresh.length;
}
