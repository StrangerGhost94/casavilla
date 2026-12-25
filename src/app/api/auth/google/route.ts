import { NextResponse, type NextRequest } from "next/server";
import { googleOn, signupChoice, startTrip, TRIP_COOKIE } from "@/lib/google";
import { safePath } from "@/lib/safe-next";
import { SITE } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** The "Continue with Google" button: off to Google's own sign-in page. */
export async function GET(req: NextRequest) {
  if (!googleOn()) return NextResponse.redirect(`${SITE}/login`);
  const { url, cookie } = await startTrip(safePath(req.nextUrl.searchParams.get("next")), signupChoice(req.nextUrl.searchParams.get("role"), req.nextUrl.searchParams.get("code")));
  const res = NextResponse.redirect(url);
  res.headers.set("Cache-Control", "no-store");
  // "lax", so the cookie comes back with the person when Google returns them.
  res.cookies.set(TRIP_COOKIE, cookie, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/auth/google", maxAge: 600 });
  return res;
}
