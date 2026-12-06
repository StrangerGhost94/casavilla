import { db } from "@/db";
import { getUser } from "@/lib/auth";

/**
 * Opening a notification marks it read, then goes where it points. The redirect is a relative address: behind
 * Railway's proxy the request's own URL is the internal one (localhost:8080), so it must never be used to build links.
 */
const go = (to: string) => new Response(null, { status: 303, headers: { Location: to, "Cache-Control": "no-store" } });

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id) || 0;
  const u = await getUser();
  if (!u) return go(`/login?next=${encodeURIComponent(`/notifications/${id}`)}`);
  const n = await db.notification.findFirst({ where: { id, userId: u.id } });
  if (n && !n.read) await db.notification.update({ where: { id }, data: { read: true } });
  // Only follow links inside the app.
  const to = n?.link && n.link.startsWith("/") && !n.link.startsWith("//") ? n.link : "/notifications";
  return go(to);
}
