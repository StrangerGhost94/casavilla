import "server-only";
import { db } from "@/db";
import { safePath } from "@/lib/safe-next";

/** Marks the person's notification read and says which page it points to. */
export async function openNotification(id: number, userId: number): Promise<string> {
  const n = await db.notification.findFirst({ where: { id, userId } });
  if (n && !n.read) await db.notification.update({ where: { id }, data: { read: true } });
  // Only follow links inside the app.
  return safePath(n?.link) || "/notifications";
}

/**
 * Where to go after signing in, or "" for the usual home. A notification's own address (/notifications/50) only
 * forwards, and the browser would keep showing it after signing in, so buttons on the page would be sent there and
 * fail. So it is followed here, straight to the real page.
 */
export async function afterSignIn(next: unknown, userId: number): Promise<string> {
  const to = safePath(next);
  const id = /^\/notifications\/(\d{1,9})\/?(?:[?#].*)?$/.exec(to)?.[1];
  return id ? openNotification(Number(id), userId) : to;
}
