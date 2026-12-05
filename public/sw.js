// CasaVilla service worker: makes the app installable, keeps app assets on the phone
// so it opens fast, and copes with flaky connections (some networks drop or block requests).
// Private pages (rent, payments, dashboards) always come fresh from the server and are never stored.
const VERSION = "cv-v39";
const PAGES = "cv-pages-v1";
// Offline copies of a tenant's or landlord's own screens (never the office's). Tied to one person: wiped as soon as
// they sign out or someone else signs in on the phone. Pages mark who they belong to with data-cv-who="role:id".
const PRIVATE = "cv-private-v1";
const PRIVATE_PATHS = /^\/(tenant(\/(rent|lease|applications|stays|requests(\/new|\/\d+)?))?|landlord(\/(tenants|statements|reports|properties))?|receipts\/\d+)$/;
const OFFLINE_ROLES = ["tenant", "landlord"];
const HOME = { tenant: "/tenant", landlord: "/landlord" };
// Saved in the background after sign-in, so they work offline even if not opened yet.
const WARM = {
  tenant: ["/tenant", "/tenant/rent", "/tenant/lease", "/tenant/requests", "/tenant/requests/new"],
  landlord: ["/landlord", "/landlord/tenants", "/landlord/statements", "/landlord/properties"],
};
const PHOTOS = "cv-photos-v1"; // public listing photos, kept on the phone so they open instantly next time
const MAX_PHOTOS = 250;
const SHELL = ["/offline.html", "/launch-720.webp", "/logo-480.webp", "/logo-light-480.webp", "/icons/icon-192.png", "/icons/apple-touch-icon.png"];

// Public marketplace pages: kept as a fallback so the app still opens (with a "not up to date" note) when the
// network fails. Nothing behind sign-in is kept, and nothing rendered for a signed-in person.
const PUBLIC = /^\/($|listings(\/\d+[\w-]*)?$|stays(\/\d+[\w-]*)?$|sale(\/\d+[\w-]*)?$|services$|shop$|build(\/plans(\/\d+[\w-]*)?)?$|(houses-for-rent|short-stays|land-for-sale|houses-for-sale)\/[\w-]+$)/;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== PAGES && k !== PHOTOS && k !== PRIVATE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A dropped request on mobile data often succeeds a moment later: try three times before giving up. */
async function fetchWithRetry(req) {
  let last;
  // With no connection at all (airplane mode, no signal) there's nothing to wait for: fall back straight away.
  for (const delay of self.navigator.onLine === false ? [0] : [0, 1500, 3500]) {
    if (delay) await wait(delay);
    try { return await fetch(req); } catch (e) { last = e; }
  }
  throw last;
}

// Saved copies are served unchanged (editing their markup breaks the app when it starts). Instead the response says
// it's an offline copy, and when it was saved, in a Server-Timing entry that components/OfflineNote.tsx reads to show
// the offline banner and hold back forms that need a connection.
const htmlResponse = (html, savedAt = 0) => new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Server-Timing": `cv-offline;desc="${savedAt}"` } });

// ---------- Private offline copies (tenants and landlords) ----------
async function owner() { const r = await (await caches.open(PRIVATE)).match("/__cv/owner"); return r ? r.text() : null; }

async function storePrivate(path, html, role) {
  const c = await caches.open(PRIVATE);
  const saved = () => new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "x-cv-saved-at": String(Date.now()) } });
  await c.put(path, saved());
  // Remember the person's home screen: opening the app offline (/app or /) goes there.
  if (path === HOME[role]) await c.put("/__cv/home", new Response(path));
}

/** Keeps the JavaScript and styles a saved page needs, so it also works offline. */
async function keepAssets(html) {
  const c = await caches.open(VERSION);
  // Scripts and styles named in the HTML, and the code chunks named only inside the page's embedded data
  // ("static/chunks/…"): Next.js loads those as the page starts, and reloads the page if one is missing.
  const urls = [...html.matchAll(/(?:\/_next\/)?(static\/(?:chunks|css|media)\/[^"'\\\s)]+?\.(?:js|css|woff2))/g)].map((m) => "/_next/" + m[1]);
  for (const u of new Set(urls)) { if (!(await c.match(u))) { try { const r = await fetch(u); if (r.ok) await c.put(u, r); } catch {} } }
}

const whoIn = (html) => { const m = html.match(/data-cv-who="([a-z]+):(\d+)"/); return m ? { who: `${m[1]}:${m[2]}`, role: m[1] } : null; };

/** After sign-in, saves the person's main screens (and recent receipts) in the background, at most every 10 minutes. */
async function warm(who, role) {
  const c = await caches.open(PRIVATE);
  const last = await c.match("/__cv/warmed");
  if (last && Date.now() - Number(await last.text()) < 600000) return;
  await c.put("/__cv/warmed", new Response(String(Date.now())));
  const paths = [...WARM[role]];
  for (let i = 0; i < paths.length; i++) {
    try {
      const res = await fetch(paths[i], { credentials: "same-origin" });
      if (!res.ok || !res.headers.get("x-cv-signed-in")) return;
      const html = await res.text();
      const w = whoIn(html);
      if (!w || w.who !== who) return; // someone else now, or signed out: stop
      await storePrivate(new URL(res.url).pathname, html, role);
      await keepAssets(html);
      if (paths[i] === "/tenant/rent") for (const m of [...new Set([...html.matchAll(/href="(\/receipts\/\d+)"/g)].map((x) => x[1]))].slice(0, 6)) paths.push(m);
    } catch { return; }
  }
}

/**
 * A signed-in page that doesn't say whose it is (the marketplace, where the app opens for tenants): find out once
 * from the profile page, at most every 10 minutes, so a tenant's screens are saved even if they only browsed homes.
 */
async function discover() {
  const c = await caches.open(PRIVATE);
  const last = await c.match("/__cv/discovered");
  if (last && Date.now() - Number(await last.text()) < 600000) return null;
  await c.put("/__cv/discovered", new Response(String(Date.now())));
  try {
    const res = await fetch("/profile", { credentials: "same-origin" });
    if (!res.ok || !res.headers.get("x-cv-signed-in")) return null;
    return whoIn(await res.text());
  } catch { return null; }
}

/** Runs after every online page load: wipes on sign-out or a change of person, saves tenant and landlord screens. */
async function afterPage(res) {
  if (!res.ok || res.type !== "basic") return;
  if (!res.headers.get("x-cv-signed-in")) { await caches.delete(PRIVATE); return; }
  if (!(res.headers.get("Content-Type") || "").includes("text/html")) return;
  const html = await res.text();
  const w = whoIn(html) || (await discover());
  if (!w) return;
  if ((await owner()) !== w.who) { await caches.delete(PRIVATE); await (await caches.open(PRIVATE)).put("/__cv/owner", new Response(w.who)); }
  if (!OFFLINE_ROLES.includes(w.role)) return;
  const url = new URL(res.url);
  if (PRIVATE_PATHS.test(url.pathname)) { await storePrivate(url.pathname + url.search, html, w.role); await keepAssets(html); }
  await warm(w.who, w.role);
}

async function savedPrivate(url) {
  const c = await caches.open(PRIVATE);
  const hit = await c.match(url.pathname + url.search);
  if (!hit && (url.pathname === "/" || url.pathname === "/app")) {
    // Send them to their saved home at its own address (showing it at /app makes the app try to refresh and reload).
    const home = await c.match("/__cv/home");
    if (home) return Response.redirect(new URL(await home.text(), self.location.origin).href, 302);
  }
  if (!hit) return null;
  const at = Number(hit.headers.get("x-cv-saved-at")) || 0;
  return htmlResponse(await hit.text(), at);
}

/** Keeps the photo store to a sensible size by dropping the oldest entries. */
async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_PHOTOS) await Promise.all(keys.slice(0, keys.length - MAX_PHOTOS).map((k) => cache.delete(k)));
}

async function stalePage(req) {
  const hit = await caches.open(PAGES).then((c) => c.match(req, { ignoreSearch: false }));
  if (!hit) return null;
  return htmlResponse(await hit.text());
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Page loads: the network (with retries); for public pages keep a copy; otherwise the offline screen.
  if (req.mode === "navigate") {
    const isPublic = PUBLIC.test(url.pathname);
    const net = fetchWithRetry(req);
    // Saving for offline runs alongside, registered now so the browser lets it finish after the page is shown.
    event.waitUntil(net.then((res) => afterPage(res.clone())).catch(() => {}));
    event.respondWith((async () => {
      try {
        const res = await net;
        // Only pages rendered for a signed-out visitor are kept (a signed-in home page can show someone's rent).
        if (isPublic && res.ok && res.type === "basic" && !res.headers.get("x-cv-signed-in")) { const copy = res.clone(); caches.open(PAGES).then((c) => c.put(req, copy)); }
        return res;
      } catch {
        return (await savedPrivate(url)) || (isPublic && (await stalePage(req))) || (await caches.match("/offline.html"));
      }
    })());
    return;
  }

  // Uploaded photos: from the phone if we have them; otherwise fetched and kept — but only public ones
  // (documents and other private files are never stored on the device).
  if (url.pathname.startsWith("/api/files/")) {
    event.respondWith((async () => {
      const cache = await caches.open(PHOTOS);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetchWithRetry(req);
      if (res.ok && (res.headers.get("Cache-Control") || "").includes("public") && (res.headers.get("Content-Type") || "").startsWith("image/")) {
        const copy = res.clone();
        event.waitUntil(cache.put(req, copy).then(() => trim(cache)));
      }
      return res;
    })());
    return;
  }

  // The logo and launch image are kept on the phone so the offline screens look right.
  if (SHELL.includes(url.pathname)) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
    return;
  }

  // Build assets are content-hashed, so they are safe to keep forever.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/splash/")) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
  }
});

// Push notifications (rent reminders, payments, repairs…): shown even when the app is closed.
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  const title = d.title || "CasaVilla";
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: d.tag || undefined,
    data: { url: d.url || "/notifications" },
  }));
});

// Tapping it opens the app on the right page (reusing an open window when there is one).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/notifications", self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin && "focus" in w) { await w.navigate(url).catch(() => {}); return w.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
