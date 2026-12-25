import { NextResponse, type NextRequest } from "next/server";
import { isIdle, SEEN_COOKIE } from "@/lib/idle";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { SITE } from "@/lib/seo";
import { isOldHost, movedPage, START_COOKIE, startFor } from "@/lib/start";

const areas = ["tenant", "landlord", "provider", "manager", "agent"] as const;

export async function middleware(req: NextRequest) {
  const res = await route(req);
  // Where the installed app should open next time (app/app/route.ts). Written only when it changes.
  const s = res.cookies.get(SESSION_COOKIE)?.value === "" ? null : await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  const start = startFor(s?.role);
  if ((req.cookies.get(START_COOKIE)?.value ?? "") !== start) {
    if (start) res.cookies.set(START_COOKIE, start, { sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
    else res.cookies.delete(START_COOKIE);
  }
  return res;
}

async function route(req: NextRequest) {
  // One address for Google and for the Play Store app: www.casavillaproperties.com → casavillaproperties.com (same path).
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  if (host.startsWith("www.")) {
    return NextResponse.redirect(`https://${host.slice(4)}${req.nextUrl.pathname}${req.nextUrl.search}`, 308);
  }
  // The address the app had before its own name. Sign-in ends at the new one, so an app added from the old one gets stuck
  // half way: everyone is sent on, and an old icon explains how to replace itself.
  if (isOldHost(host, SITE)) {
    if (req.nextUrl.pathname === "/app") return new NextResponse(movedPage(SITE), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    return NextResponse.redirect(`${SITE}${req.nextUrl.pathname}${req.nextUrl.search}`, 308);
  }
  const area = req.nextUrl.pathname.split("/")[1];
  const s = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  // An office account nobody has used for a while: signed out, and back to the same page after signing in.
  if (s && (await isIdle(s, req.cookies.get(SEEN_COOKIE)?.value))) {
    const res = area === "manager" ? NextResponse.redirect(new URL(`/login?idle=1&next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`, req.url)) : NextResponse.next();
    res.cookies.delete(SESSION_COOKIE);
    return res;
  }
  if (!(areas as readonly string[]).includes(area)) {
    // Public pages: tell the service worker not to keep a public copy when someone is signed in.
    const res = NextResponse.next();
    if (req.cookies.get(SESSION_COOKIE)) res.headers.set("x-cv-signed-in", "1");
    return res;
  }
  if (!s) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(req.nextUrl.pathname)}`, req.url));
  if (s.role !== area) return NextResponse.redirect(new URL(`/${s.role}`, req.url));
  // Signed-in screens: the service worker keeps a tenant's or landlord's own screens for offline use, and wipes
  // them when a page comes back without this header (signed out).
  const res = NextResponse.next();
  res.headers.set("x-cv-signed-in", "1");
  return res;
}

export const config = {
  // Every page (for the www redirect), but not Next's static files or the API (payment webhooks must never be redirected).
  matcher: ["/((?!_next/static|_next/image|api/).*)"],
};
