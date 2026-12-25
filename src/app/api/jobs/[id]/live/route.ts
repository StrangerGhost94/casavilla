import { db } from "@/db";
import { getUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** When this job last changed, so an open job page knows to refresh itself. Only for the people on the job. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  const u = await getUser(), id = Number((await params).id);
  if (!u || !Number.isSafeInteger(id)) return Response.json({}, { status: 401, headers });
  const j = await db.job.findUnique({ where: { id }, select: { updatedAt: true, requesterId: true, landlordId: true, providerId: true } });
  if (!j || (u.role !== "manager" && ![j.requesterId, j.landlordId, j.providerId].includes(u.id))) return Response.json({}, { status: 404, headers });
  return Response.json({ at: j.updatedAt.getTime() }, { headers });
}
