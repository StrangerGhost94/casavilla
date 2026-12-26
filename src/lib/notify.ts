import "server-only";
import { db } from "@/db";
import { sendPush } from "./push";
import { alertTelegram } from "./telegram";

/** Super admins who connected Telegram get everything there. `important` also reaches staff and providers there, with a sound: keep it to things they must act on. */
type Opts = { important?: boolean };

export async function notify(userId: number | null | undefined, message: string, link?: string, opts: Opts = {}) {
  if (!userId) return;
  const n = await db.notification.create({ data: { userId, message, link } });
  pushFor(userId, n.id, message, link);
  toTelegram([{ userId, id: n.id, message, link, ...opts }]);
}

/** Also pops up on the person's phone, opening the notification (which marks it read and follows its link). */
function pushFor(userId: number, id: number | undefined, message: string, link?: string) {
  // Not awaited: whoever pressed the button shouldn't wait for phones to be reached. (Our server keeps running after replying.)
  void sendPush(userId, { body: message, url: id ? `/notifications/${id}` : link }).catch((e) => console.error("push", e));
}
function toTelegram(notes: { userId: number; id?: number; message: string; link?: string | null; important?: boolean }[]) {
  void alertTelegram(notes.map((n) => ({ userId: n.userId, message: n.message, path: n.id ? `/notifications/${n.id}` : n.link, important: n.important }))).catch((e) => console.error("telegram", (e as Error).message));
}

/** Sends a reminder only once per key (e.g. "due:42"), however many times housekeeping runs. Returns true when sent. */
export async function notifyOnce(key: string, userId: number | null | undefined, message: string, link?: string, opts: Opts = {}) {
  if (!userId) return false;
  const r = await db.notification.createMany({ data: [{ key: `${key}#${userId}`, userId, message, link }], skipDuplicates: true });
  if (r.count > 0) {
    const n = await db.notification.findUnique({ where: { key: `${key}#${userId}` }, select: { id: true } });
    pushFor(userId, n?.id, message, link);
    toTelegram([{ userId, id: n?.id, message, link, ...opts }]);
  }
  return r.count > 0;
}

export type Note = { key?: string; userId: number | null | undefined; message: string; link?: string } & Opts;
/** Many at once, in one trip to the database: each with a key is sent only once ever, like notifyOnce. Returns how many were new. */
export async function notifyAll(notes: Note[]) {
  const all = notes.filter((n): n is Note & { userId: number } => !!n.userId);
  let sent = 0;
  for (let i = 0; i < all.length; i += 500) {
    const made = await db.notification.createManyAndReturn({
      data: all.slice(i, i + 500).map(({ key, userId, message, link }) => ({ key: key ? `${key}#${userId}` : null, userId, message, link })),
      skipDuplicates: true, select: { id: true, key: true, userId: true, message: true, link: true },
    });
    const important = new Set(all.filter((n) => n.important).map((n) => `${n.userId} ${n.message}`));
    for (const n of made) pushFor(n.userId, n.id, n.message, n.link ?? undefined);
    toTelegram(made.map((n) => ({ ...n, important: important.has(`${n.userId} ${n.message}`) })));
    sent += made.length;
  }
  return sent;
}

export async function managerIds() {
  return (await db.user.findMany({ where: { role: "manager", status: "active" }, select: { id: true } })).map((m) => m.id);
}

export async function notifyManagers(message: string, link?: string, key?: string, opts: Opts = {}) {
  await notifyAll((await managerIds()).map((userId) => ({ key, userId, message, link, ...opts })));
}
