import { db } from "@/db";
import { secretIsStrong } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Is this server fit to take visitors? Railway asks before switching to a new deploy (railway.json), so a broken one never goes live. */
export async function GET() {
  let ok = secretIsStrong();
  if (!ok) console.error("health: AUTH_SECRET must be set to at least 32 characters");
  try { await db.$queryRaw`SELECT 1`; } catch (e) { ok = false; console.error("health: database", e); }
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
