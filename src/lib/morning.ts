import "server-only";
import { db } from "@/db";
import { fmtDate, kampalaStart, kampalaToday, ugx, ymd } from "./format";
import { portfolioStats } from "./portfolio-stats";
import { sendTelegram, telegramConfigured } from "./telegram";
import { officeTodos, type Todo } from "./office-todos";
import { seenFrom, todoList } from "./todo-text";

/** Kampala hours between which the summary may go out. If the site is down at 7, it goes out when it is back, but not in the afternoon. */
const FROM = 7, UNTIL = 12, NAMES = 5;
const s = (n: number) => (n === 1 ? "" : "s");
export const kampalaHour = (now: Date) => Number(now.toLocaleString("en-GB", { timeZone: "Africa/Kampala", hour: "2-digit", hourCycle: "h23" }));

/** What a super admin reads each morning: money in, who is late, repairs, and everything on their to-do list. */
export async function morningText(todos: Todo[]): Promise<string> {
  const today = kampalaToday(), start = kampalaStart(today);
  const dayBefore = new Date(start.getTime() - 86400000);
  const [stats, paid, late, open, unassigned] = await Promise.all([
    portfolioStats(),
    db.payment.aggregate({ _sum: { amount: true }, _count: true, where: { status: "success", paidAt: { gte: dayBefore, lt: start } } }),
    db.charge.findMany({ where: { status: { not: "paid" }, dueDate: { lt: new Date(`${today}T00:00:00Z`) }, lease: { status: "active" } }, select: { amount: true, paid: true, leaseId: true, dueDate: true, lease: { select: { tenant: { select: { name: true } } } } } }),
    db.job.count({ where: { status: { notIn: ["done", "cancelled"] } } }),
    db.job.count({ where: { providerId: null, status: { notIn: ["done", "cancelled"] } } }),
  ]);
  const owed = new Map<number, { name: string; amount: number; since: Date }>();
  for (const c of late) {
    const o = owed.get(c.leaseId);
    owed.set(c.leaseId, { name: c.lease.tenant.name, amount: (o?.amount ?? 0) + c.amount - c.paid, since: o && o.since < c.dueDate ? o.since : c.dueDate });
  }
  const worst = [...owed.values()].sort((a, b) => b.amount - a.amount);
  const days = (d: Date) => Math.round((Date.parse(today) - Date.parse(ymd(d))) / 86400000);
  return [
    `Good morning. CasaVilla on ${fmtDate(new Date(`${today}T00:00:00Z`))}`,
    "",
    `Received yesterday: ${ugx(paid._sum.amount ?? 0)}${paid._count ? ` (${paid._count} payment${s(paid._count)})` : ""}`,
    `Received this month: ${ugx(stats.collected)}`,
    "",
    worst.length ? `Late: ${worst.length} tenant${s(worst.length)}, ${ugx(stats.arrears)}` : "Late: nobody",
    ...worst.slice(0, NAMES).map((w) => `• ${w.name.slice(0, 40)}: ${ugx(w.amount)}, ${days(w.since)} day${s(days(w.since))}`),
    ...(worst.length > NAMES ? [`• and ${worst.length - NAMES} more`] : []),
    "",
    `Open repairs: ${open}${unassigned ? ` (${unassigned} with no provider)` : ""}`,
    "",
    todoList(todos),
  ].join("\n");
}

/** Once each morning, to everyone in the office who connected Telegram: staff get the to-do list, super admins the money too. Tried again the next hour if Telegram didn't answer. */
export async function morningSummaries(now = new Date()): Promise<number> {
  if (!telegramConfigured()) return 0;
  const hour = kampalaHour(now);
  if (hour < FROM || hour >= UNTIL) return 0;
  const links = await db.telegramLink.findMany({ where: { chatId: { not: null }, user: { role: "manager", status: "active" } }, select: { userId: true, user: { select: { id: true, superAdmin: true } } } });
  let sent = 0;
  for (const { userId, user } of links) {
    const key = `morning:${kampalaToday()}:${userId}`;
    if (!(await db.marker.createMany({ data: [{ key }], skipDuplicates: true })).count) continue;
    const todos = await officeTodos(user);
    if (await sendTelegram(userId, user.superAdmin ? await morningText(todos) : `Good morning.\n\n${todoList(todos)}`, "/manager")) {
      sent++;
      await db.telegramLink.updateMany({ where: { userId }, data: { todoSeen: seenFrom(todos) } });
    }
    else await db.marker.deleteMany({ where: { key } });
  }
  return sent;
}
