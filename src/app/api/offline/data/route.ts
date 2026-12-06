import { getUser } from "@/lib/auth";
import { landlordSnapshot, tenantSnapshot } from "@/lib/offline-data";

/** A tenant's or landlord's own data for offline use (see lib/offline-data.ts). Never cached on the way. */
export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getUser();
  if (!u || (u.role !== "tenant" && u.role !== "landlord")) return Response.json({ error: "Not available" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const data = u.role === "tenant" ? await tenantSnapshot(u) : await landlordSnapshot(u);
  return Response.json({ who: `${u.role}:${u.id}`, savedAt: Date.now(), data }, { headers: { "Cache-Control": "private, no-store" } });
}
