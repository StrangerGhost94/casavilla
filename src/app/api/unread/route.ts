import { db } from "@/db";
import { getUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** How many notifications are unread, and the newest of them, for the pop-up and the number on the app's icon. */
export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  const u = await getUser();
  if (!u) return Response.json({ count: 0, latest: null }, { status: 401, headers });
  const [count, latest] = await Promise.all([
    db.notification.count({ where: { userId: u.id, read: false } }),
    db.notification.findFirst({ where: { userId: u.id, read: false }, orderBy: { id: "desc" }, select: { id: true, message: true } }),
  ]);
  return Response.json({ count, latest }, { headers });
}
