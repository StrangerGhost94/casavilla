/**
 * The way someone came through the app, so Back returns to the page they were on (Profile → Activity → back to
 * Profile) instead of always going Home. Plain functions; components/Back.tsx keeps the list for the open tab.
 */
export type Stop = {
  url: string;
  /** The browser's own previous entry is the stop before this one, so its Back can be used (it keeps the scroll). */
  direct: boolean;
};

const parts = (url: string) => new URL(url, "http://x");
/** Same page = same path. Filters don't count as a step; a settings section opened with ?open= does. */
function keyOf(url: string) {
  const u = parts(url);
  const open = u.searchParams.get("open");
  return u.pathname + (open ? `?open=${open}` : "");
}

/** Back never lands on a form that was just sent, a payment screen, sign-in or a page that only forwards. */
const PASS_BY = /\/(new|edit)$|\/pay\/|^\/(login|register|forgot|onboarding|offline|app)$|^\/notifications\/\d+$/;
const PRIVATE = /^\/(manager|landlord|tenant|provider|agent|profile|notifications|receipts|saved|viewings|orders)(\/|$)/;
const HOMES = new Set(["/manager", "/landlord", "/tenant", "/provider", "/agent"]);

/** The trail after arriving at `url`. `popped`: the browser's Back or Forward brought them here. */
export function step(trail: Stop[], url: string, popped: boolean): Stop[] {
  const path = parts(url).pathname;
  // Signing in, perhaps as someone else on a shared phone: forget the account pages.
  if (path === "/login") trail = trail.filter((s) => !PRIVATE.test(parts(s.url).pathname)).map((s) => ({ ...s, direct: false }));
  if (HOMES.has(path)) return [{ url, direct: false }];
  const key = keyOf(url), top = trail.at(-1);
  if (top && keyOf(top.url) === key) return top.url === url ? trail : [...trail.slice(0, -1), { url, direct: popped && top.direct }];
  // One settings section swapped for another.
  if (top && parts(top.url).pathname === path && key !== path && keyOf(top.url) !== path) return [...trail.slice(0, -1), { url, direct: top.direct }];
  const seen = trail.findIndex((s) => keyOf(s.url) === key);
  if (seen >= 0) {
    // Going back up: the browser's Back, the page Back would open, or a link to a page above this one.
    const prev = backFrom(trail);
    const up = popped || (prev && keyOf(prev.url) === key) || (top && parts(top.url).pathname.startsWith(path + "/"));
    if (up) return [...trail.slice(0, seen), { url, direct: popped && trail[seen].direct }];
    // Reached again from somewhere else: it moves to the end, so each page is in the list once and Back can't go in circles.
    trail = trail.filter((_, i) => i !== seen).map((s, i) => (i === seen ? { ...s, direct: false } : s));
  }
  return [...trail, { url, direct: !!top && !popped }].slice(-40);
}

/** Where Back goes from the last stop, or null when they came from outside (an alert, a shared link). */
export function backFrom(trail: Stop[]): Stop | null {
  for (let i = trail.length - 2; i >= 0; i--) {
    if (!PASS_BY.test(parts(trail[i].url).pathname)) return { url: trail[i].url, direct: i === trail.length - 2 && trail[i + 1].direct };
  }
  return null;
}

/** The page above this one, for when there is nothing to go back to. */
export function parentOf(path: string, root: string) {
  if (path.startsWith("/tenant/pay/")) return "/tenant/rent";
  if (path.startsWith("/tenant/inspections/")) return "/tenant/lease";
  const segs = path.split("/").filter(Boolean);
  return segs.length > 2 ? "/" + segs.slice(0, -1).join("/") : root;
}

/** The same for the public pages. */
export function publicParent(path: string) {
  if (/^\/build\/(my|pay|receipt)\/./.test(path)) return "/build/my";
  const area = /^\/(houses-for-rent|apartments-for-rent|short-stays|land-for-sale|houses-for-sale)\/./.exec(path)?.[1];
  if (area) return area === "short-stays" ? "/stays" : area.endsWith("sale") ? "/sale" : "/listings";
  const segs = path.split("/").filter(Boolean);
  return segs.length > 1 ? "/" + segs.slice(0, -1).join("/") : "/";
}
