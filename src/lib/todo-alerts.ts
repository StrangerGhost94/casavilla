import "server-only";
import { db } from "@/db";
import { morningSummaries, kampalaHour } from "./morning";
import { officeTodos } from "./office-todos";
import { sendTelegram, telegramConfigured } from "./telegram";
import { newTodos, readSeen, seenFrom, todoList } from "./todo-text";

/** No to-do messages at night; whatever came in is in the 7 o'clock summary. */
const FROM = 7, UNTIL = 21, MINUTES = 5;

/**
 * Tells everyone in the office who connected Telegram when something new needs doing. One message with everything
 * new since the last one, and silence when nothing is. Runs every few minutes (instrumentation-node.ts).
 */
export async function todoAlerts(now = new Date()): Promise<number> {
  if (!telegramConfigured()) return 0;
  const hour = kampalaHour(now);
  if (hour < FROM || hour >= UNTIL) return 0;
  // Two copies of the app (during an update) must not both send.
  const slot = Math.floor(now.getTime() / (MINUTES * 60_000));
  if (!(await db.marker.createMany({ data: [{ key: `todo:${slot}` }], skipDuplicates: true })).count) return 0;
  await morningSummaries(now); // first, as it already has the whole list
  const links = await db.telegramLink.findMany({ where: { chatId: { not: null }, user: { role: "manager", status: "active" } }, select: { userId: true, todoSeen: true, user: { select: { id: true, superAdmin: true } } } });
  let sent = 0;
  for (const l of links) {
    const rows = await officeTodos(l.user), was = readSeen(l.todoSeen), is = seenFrom(rows);
    const text = was ? newTodos(rows, was) : Object.keys(is).length ? todoList(rows) : null;
    if (text && !(await sendTelegram(l.userId, text, "/manager"))) continue; // not told yet: tried again next time
    if (text) sent++;
    // Things done are taken off too, so the next one counts as new.
    if (JSON.stringify(was) !== JSON.stringify(is)) await db.telegramLink.updateMany({ where: { userId: l.userId }, data: { todoSeen: is } });
  }
  return sent;
}
