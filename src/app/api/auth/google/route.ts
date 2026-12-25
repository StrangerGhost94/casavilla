import { NextResponse, type NextRequest } from "next/server";
import { googleOn, insideAnotherApp, signupChoice, startTrip, TRIP_COOKIE } from "@/lib/google";
import { getUser } from "@/lib/auth";
import { safePath } from "@/lib/safe-next";
import { SITE } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** The "Continue with Google" button: off to Google's own sign-in page. */
export async function GET(req: NextRequest) {
  if (!googleOn()) return NextResponse.redirect(`${SITE}/login`);
  const q = req.nextUrl.searchParams;
  // Google sends people back to our main address, and cookies don't follow from any other: start there too (once).
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  if (host && host !== new URL(SITE).host && !q.has("moved")) {
    const to = new URLSearchParams(q); to.set("moved", "1");
    return NextResponse.redirect(`${SITE}/api/auth/google?${to}`);
  }
  const next = safePath(q.get("next"));
  if (insideAnotherApp(req.headers.get("user-agent") ?? "")) return NextResponse.redirect(`${SITE}/login?google=browser${next ? `&next=${encodeURIComponent(next)}` : ""}`);
  const me = q.get("connect") ? await getUser() : null;
  const { url, cookie } = await startTrip(next, signupChoice(q.get("role"), q.get("code")), me ? String(me.id) : "", q.get("app") === "1");
  const res = NextResponse.redirect(url);
  res.headers.set("Cache-Control", "no-store");
  // "lax", so the cookie comes back with the person when Google returns them.
  res.cookies.set(TRIP_COOKIE, cookie, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/auth/google", maxAge: 600 });
  return res;
}
