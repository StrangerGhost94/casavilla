import "server-only";
import { db } from "@/db";
import { sendPush } from "./push";
import { sendTelegram } from "./telegram";

/** `important` also sends it to Telegram, for the super admins and providers who connected theirs. Keep it to things they must act on. */
type Opts = { important?: boolean };

export async function notify(userId: number | null | undefined, message: string, link?: string, opts: Opts = {}) {
  if (!userId) return;
  const n = await db.notification.create({ data: { userId, message, link } });
  pushFor(userId, n.id, message, link, opts);
}

/** Also pops up on the person's phone, opening the notification (which marks it read and follows its link). */
function pushFor(userId: number, id: number | undefined, message: string, link?: string, opts: Opts = {}) {
  // Not awaited: whoever pressed the button shouldn't wait for phones to be reached. (Our server keeps running after replying.)
  void sendPush(userId, { body: message, url: id ? `/notifications/${id}` : link }).catch((e) => console.error("push", e));
  if (opts.important) void sendTelegram(userId, message, id ? `/notifications/${id}` : link);
}

/** Sends a reminder only once per key (e.g. "due:42"), however many times housekeeping runs. Returns true when sent. */
export async function notifyOnce(key: string, userId: number | null | undefined, message: string, link?: string, opts: Opts = {}) {
  if (!userId) return false;
  const r = await db.notification.createMany({ data: [{ key: `${key}#${userId}`, userId, message, link }], skipDuplicates: true });
  if (r.count > 0) {
    const n = await db.notification.findUnique({ where: { key: `${key}#${userId}` }, select: { id: true } });
    pushFor(userId, n?.id, message, link, opts);
  }
  return r.count > 0;
}

export async function managerIds() {
  return (await db.user.findMany({ where: { role: "manager", status: "active" }, select: { id: true } })).map((m) => m.id);
}

export async function notifyManagers(message: string, link?: string, key?: string, opts: Opts = {}) {
  for (const id of await managerIds()) {
    if (key) await notifyOnce(key, id, message, link, opts);
    else await notify(id, message, link, opts);
  }
}
