/// <reference lib="webworker" />
/**
 * CasaVilla's offline helper (service worker), bundled to public/sw.js by scripts/build-sw.mjs after `next build`.
 *  - Keeps the app's code, logo and the offline screens (app/offline) on the phone (Workbox precache).
 *  - Pages always come from the network. Without one: a tenant or landlord gets their own screens drawn from the
 *    data saved on the phone (lib/offline-idb.ts); public pages show the last copy kept; otherwise offline.html.
 *  - Sends things done offline (repairs, viewing requests, enquiries) by background sync, even with the app closed.
 *  - Signing out wipes everything saved for the person. Nothing behind sign-in is kept as a page.
 */
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { clearAll, getSnapshot, kvGet, kvSet, sendOutbox, changed, OUTBOX_SYNC_TAG, type Saved } from "../lib/offline-idb";

declare const self: ServiceWorkerGlobalScope;
declare const __PRECACHE__: { url: string; revision: string | null }[];

const PAGES = "cv-pages-v1"; // last copies of public pages, rendered for a signed-out visitor
const PHOTOS = "cv-photos-v1"; // public listing photos
const STATIC = "cv-static-v1"; // content-hashed build files

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
// "/offline?from=…" is the same page whatever the query.
precacheAndRoute(__PRECACHE__, { ignoreURLParametersMatching: [/.*/] });

self.addEventListener("activate", (event) => {
  // Caches of the previous, hand-written helper (including its saved private pages).
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => /^cv-v\d+$/.test(k) || k === "cv-private-v1").map((k) => caches.delete(k)))));
});

// Public marketplace pages: a fallback copy so the app still opens offline (with "Offline · saved …").
const PUBLIC = /^\/($|listings(\/\d+[\w-]*)?$|stays(\/\d+[\w-]*)?$|sale(\/\d+[\w-]*)?$|services$|shop$|build(\/plans(\/\d+[\w-]*)?)?$|(houses-for-rent|short-stays|land-for-sale|houses-for-sale)\/[\w-]+$)/;
// The person's own screens: offline, these open the saved-data screens instead.
const OWN = /^\/($|app$|tenant(\/|$)|landlord(\/|$)|receipts\/\d+|profile$|notifications$)/;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A dropped request on mobile data often succeeds a moment later; with no connection at all, fail at once. */
async function fetchWithRetry(req: Request) {
  let last: unknown;
  // Coming back from Google carries a code that works once: asking twice would turn a success into an error.
  const once = self.navigator.onLine === false || new URL(req.url).pathname.startsWith("/api/");
  for (const delay of once ? [0] : [0, 1500, 3500]) {
    if (delay) await wait(delay);
    try { return await fetch(req); } catch (e) { last = e; }
  }
  throw last;
}

// Saved copies are served unchanged; a Server-Timing entry tells the page (StatusPill) it's a copy and when it was saved.
async function savedCopy(res: Response) {
  const at = Number(res.headers.get("x-cv-saved-at")) || 0;
  return new Response(await res.text(), { headers: { "Content-Type": "text/html; charset=utf-8", "Server-Timing": `cv-offline;desc="${at}"` } });
}
async function keepPublic(req: Request, res: Response) {
  const c = await caches.open(PAGES);
  await c.put(req, new Response(await res.text(), { headers: { "Content-Type": "text/html; charset=utf-8", "x-cv-saved-at": String(Date.now()) } }));
  const keys = await c.keys();
  if (keys.length > 60) await Promise.all(keys.slice(0, keys.length - 60).map((k) => c.delete(k)));
}

/**
 * After a signed-in page: refresh the person's saved data now and then. Tenants and landlords only: the page itself
 * notes who is signed in and saves the first copy (OfflineSync), so nobody else's phone asks for something it can't have.
 */
async function refreshData() {
  if (!/^(tenant|landlord):/.test((await kvGet<string>("who").catch(() => undefined)) ?? "")) return;
  const last = await kvGet<number>("dataTried").catch(() => undefined);
  const s = await getSnapshot();
  if (s && last && Date.now() - last < 10 * 60_000) return;
  if (!s && last && Date.now() - last < 60_000) return;
  await kvSet("dataTried", Date.now());
  const res = await fetch("/api/offline/data", { credentials: "same-origin", cache: "no-store" });
  if (!res.ok) return;
  const fresh = (await res.json()) as Saved;
  const who = await kvGet<string>("who").catch(() => undefined);
  if (who && who !== fresh.who) await clearAll(); // someone else on this phone now
  await kvSet("who", fresh.who);
  await kvSet("snapshot", fresh);
  await kvSet("dataTried", Date.now());
  changed();
}

/** Runs after each page that loaded: signed out → forget everything; signed in → keep their data fresh. */
async function afterPage(res: Response) {
  if (!res.ok || res.type !== "basic" || !(res.headers.get("Content-Type") || "").includes("text/html")) return;
  if (!res.headers.get("x-cv-signed-in")) {
    void (self.navigator as Navigator & { clearAppBadge?: () => Promise<void> }).clearAppBadge?.()?.catch(() => {});
    if ((await kvGet("who").catch(() => undefined)) || (await getSnapshot())) await clearAll();
    return;
  }
  await refreshData();
}

const toOffline = (url: URL) => Response.redirect(new URL(`/offline?from=${encodeURIComponent(url.pathname + url.search)}`, self.location.origin).href, 302);

registerRoute(({ request, url }) => request.mode === "navigate" && url.origin === self.location.origin, async ({ request, url, event }) => {
  const net = fetchWithRetry(request);
  (event as ExtendableEvent).waitUntil(net.then((r) => afterPage(r.clone())).catch(() => {}));
  try {
    const res = await net;
    // Only public pages rendered for a signed-out visitor are kept (a signed-in home page can show someone's rent).
    if (PUBLIC.test(url.pathname) && res.ok && res.type === "basic" && !res.headers.get("x-cv-signed-in")) (event as ExtendableEvent).waitUntil(keepPublic(request, res.clone()));
    return res;
  } catch {
    const data = await getSnapshot().catch(() => null);
    if (data && OWN.test(url.pathname)) return toOffline(url);
    const stale = PUBLIC.test(url.pathname) ? await caches.open(PAGES).then((c) => c.match(request)) : undefined;
    if (stale) return savedCopy(stale);
    if (data) return toOffline(url);
    return (await matchPrecache("/offline.html")) ?? Response.error();
  }
});

// Build files are content-hashed: keep them.
registerRoute(({ url }) => url.origin === self.location.origin && /^\/(_next\/static|icons|splash)\//.test(url.pathname),
  new CacheFirst({ cacheName: STATIC, plugins: [new CacheableResponsePlugin({ statuses: [200] }), new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 60 * 86400, purgeOnQuotaError: true })] }));

// Listing photos: kept, but only public images (documents and private files are never stored on the phone).
registerRoute(({ url }) => url.origin === self.location.origin && url.pathname.startsWith("/api/files/"),
  new CacheFirst({ cacheName: PHOTOS, plugins: [
    { cacheWillUpdate: async ({ response }) => (response.ok && (response.headers.get("Cache-Control") || "").includes("public") && (response.headers.get("Content-Type") || "").startsWith("image/") ? response : null) },
    new ExpirationPlugin({ maxEntries: 250, maxAgeSeconds: 30 * 86400, purgeOnQuotaError: true }),
  ] }));

/* ----------------------------------------- Outbox (background sync) ----------------------------------------- */
async function flush(retry: boolean) {
  const r = await sendOutbox();
  const text = r.sent.length === 1 ? `“${r.sent[0].title}” sent to CasaVilla` : r.sent.length ? `${r.sent.length} items sent to CasaVilla` : null;
  if (text) {
    const wins = await self.clients.matchAll({ type: "window" });
    if (wins.length) wins.forEach((w) => w.postMessage({ type: "outbox-sent", text }));
    else if (Notification.permission === "granted") await self.registration.showNotification("Sent to CasaVilla", { body: text, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: "cv-outbox", data: { url: "/" } });
  }
  if (retry && r.waiting > 0) throw new Error("still waiting"); // the browser tries again later
}
self.addEventListener("sync", ((event: ExtendableEvent & { tag: string }) => {
  if (event.tag === OUTBOX_SYNC_TAG) event.waitUntil(flush(true));
}) as EventListener);
self.addEventListener("message", (event) => {
  if (event.data?.type === "send-outbox") event.waitUntil(flush(false).catch(() => {}));
});

/* ---------------------------------------------- Notifications ---------------------------------------------- */
// Push notifications (rent reminders, payments, repairs…): shown even when the app is closed.
self.addEventListener("push", (event) => {
  let d: { title?: string; body?: string; tag?: string; url?: string; unread?: number } = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data?.text() }; }
  // The number on the app's icon, and the pop-up inside the app if it's open.
  if (d.unread) event.waitUntil((self.navigator as Navigator & { setAppBadge?: (n: number) => Promise<void> }).setAppBadge?.(d.unread)?.catch(() => {}) ?? Promise.resolve());
  event.waitUntil(self.clients.matchAll({ type: "window" }).then((ws) => ws.forEach((w) => w.postMessage({ type: "cv-new-note" }))));
  event.waitUntil(self.registration.showNotification(d.title || "CasaVilla", {
    body: d.body || "", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: d.tag || undefined, data: { url: d.url || "/notifications" },
  }));
});
// Tapping it opens the app on the right page (reusing an open window when there is one).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/notifications", self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin && "focus" in w) { await w.navigate(url).catch(() => {}); return void (await w.focus()); }
    }
    await self.clients.openWindow(url);
  })());
});
