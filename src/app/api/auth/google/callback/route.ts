import { NextResponse, type NextRequest } from "next/server";
import { homeFor, startSession } from "@/lib/auth";
import { finishTrip, googleOn, NEW_COOKIE, readTrip, sealPerson, TRIP_COOKIE } from "@/lib/google";
import { matchGoogle } from "@/lib/google-account";
import { afterSignIn } from "@/lib/open-notification";
import { SITE } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Google sends people back here. They end up signed in, on the short sign-up form, or on the sign-in page with a reason. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const trip = await readTrip(req.cookies.get(TRIP_COOKIE)?.value);
  const go = (path: string) => {
    const res = NextResponse.redirect(`${SITE}${path}`);
    res.headers.set("Cache-Control", "no-store");
    res.cookies.set(TRIP_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
    return res;
  };
  const withNext = (path: string) => (trip?.next ? `${path}${path.includes("?") ? "&" : "?"}next=${encodeURIComponent(trip.next)}` : path);
  const stop = (why: string) => go(withNext(`/login?google=${why}`));
  if (!googleOn() || !trip || q.get("state") !== trip.state) return stop("failed");
  if (q.get("error")) return stop(q.get("error") === "access_denied" ? "cancelled" : "failed");
  try {
    const person = await finishTrip(q.get("code") || "", trip);
    const m = await matchGoogle(person);
    if ("error" in m) return stop(m.error);
    if ("isNew" in m) {
      const res = go(withNext(`/register?google=1${trip.role ? `&role=${trip.role}` : ""}${trip.code ? `&code=${trip.code}` : ""}`));
      res.cookies.set(NEW_COOKIE, await sealPerson(person), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 1800 });
      return res;
    }
    await startSession(m.user);
    return go((await afterSignIn(trip.next, m.user.id)) || (m.user.role === "tenant" ? "/" : homeFor(m.user.role)));
  } catch (e) {
    console.error("google sign-in", e instanceof Error ? e.message : e);
    return stop("failed");
  }
}
