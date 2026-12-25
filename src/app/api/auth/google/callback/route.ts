import { NextResponse, type NextRequest } from "next/server";
import { getUser, homeFor, startSession } from "@/lib/auth";
import { CONNECT_COOKIE, finishTrip, GOOGLE_ERRORS, googleOn, LAST_COOKIE, lastCookie, NEW_COOKIE, readTrip, sealPerson, TRIP_COOKIE } from "@/lib/google";
import { connectGoogle, matchGoogle } from "@/lib/google-account";
import { noteSignIn } from "@/lib/sign-ins";
import { afterSignIn } from "@/lib/open-notification";
import { backInApp } from "@/lib/google-back";
import { SITE } from "@/lib/seo";

export const dynamic = "force-dynamic";

const short = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" } as const;
const ROLE = { tenant: "a tenant", landlord: "a landlord", provider: "a service provider", agent: "an agent", manager: "office staff", caretaker: "a caretaker" };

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
  // From the profile ("Connect Google"): back there with the result, and still signed in as before.
  const me = trip?.account ? await getUser() : null;
  const connecting = !!trip?.account;
  const profile = (key: "done" | "error", text: string) => go(`/profile?open=google&${key}=${encodeURIComponent(text)}`);
  const stop = (why: string) => (connecting && me ? profile("error", GOOGLE_ERRORS[why]) : go(withNext(`/login?google=${why}`)));
  if (!googleOn() || !trip || q.get("state") !== trip.state) return stop("failed");
  if (q.get("error")) return stop(q.get("error") === "access_denied" ? "cancelled" : "failed");
  try {
    const person = await finishTrip(q.get("code") || "", trip);
    if (connecting) {
      if (!me || String(me.id) !== trip.account) return stop("failed");
      return (await connectGoogle(me, person.sub, "from the profile")) ? profile("done", "Google is connected. Next time, sign in with one tap.") : profile("error", "That Google account already opens another CasaVilla account.");
    }
    const m = await matchGoogle(person);
    if ("error" in m) {
      if (m.refused) await noteSignIn({ userId: m.refused, event: "refused", method: "google" });
      const res = stop(m.error);
      if (m.error === "connect") res.cookies.set(CONNECT_COOKIE, await sealPerson(person, "connect"), { ...short, maxAge: 900 });
      return res;
    }
    if ("isNew" in m) {
      const res = go(withNext(`/register?google=1${trip.role ? `&role=${trip.role}` : ""}${trip.code ? `&code=${trip.code}` : ""}`));
      res.cookies.set(NEW_COOKIE, await sealPerson(person), { ...short, maxAge: 1800 });
      return res;
    }
    await startSession(m.user, true, "google");
    const to = (await afterSignIn(trip.next, m.user.id)) || (m.user.role === "tenant" ? "/" : homeFor(m.user.role));
    // They have an account already, so it stays what it is: say so when they had chosen something else on the sign-up form.
    const other = trip.role && trip.role !== m.user.role ? `You already have a CasaVilla account as ${ROLE[m.user.role]}, so we signed you in to it.` : "";
    const [path, hash = ""] = to.split("#");
    const end = other ? `${path}${path.includes("?") ? "&" : "?"}done=${encodeURIComponent(other)}${hash && `#${hash}`}` : to;
    const res = go(end);
    if (trip.app) {
      // It began in the installed app: make sure it ends there too, not in a browser window left on top of it.
      const page = new NextResponse(backInApp(end), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "x-cv-signed-in": "1" } });
      page.cookies.set(TRIP_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
      page.cookies.set(LAST_COOKIE, "google", lastCookie);
      return page;
    }
    res.cookies.set(LAST_COOKIE, "google", lastCookie);
    return res;
  } catch (e) {
    console.error("google sign-in", e instanceof Error ? e.message : e);
    return stop("failed");
  }
}
