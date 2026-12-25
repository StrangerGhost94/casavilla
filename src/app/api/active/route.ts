import { cookies } from "next/headers";
import { endSession, getUser } from "@/lib/auth";
import { SEEN_COOKIE, signSeen } from "@/lib/idle";
import { noteSignIn } from "@/lib/sign-ins";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** An office account is being used on this device (sent by IdleWatch, at most once a minute). */
export async function POST() {
  const u = await getUser();
  if (!u) return new Response(null, { status: 401, headers });
  if (u.role === "manager") {
    (await cookies()).set(SEEN_COOKIE, await signSeen(u.id), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 86400 });
  }
  return new Response(null, { status: 204, headers });
}

/** Left unused: sign out. */
export async function DELETE() {
  const u = await getUser();
  if (u?.role === "manager") {
    await noteSignIn({ userId: u.id, event: "out", method: "idle" });
    await endSession();
  }
  return new Response(null, { status: 204, headers });
}
