import "server-only";
import { db } from "@/db";
import { audit } from "./audit";
import { daysBetween, fmtDate, kampalaToday, ugx, ymd } from "./format";
import { emailHtml, mailConfigured, queueEmail } from "./mail";
import { provider } from "./momo";
import { reminderStage } from "./reminder-stage";
import { SITE } from "./seo";
import { INVITE_SUBJECT, NO_PASSWORD } from "./tenant-import";

type Open = { description: string; amount: number; paid: number; dueDate: Date };

/**
 * Emails a day for reminders. The email service allows a limited number a day, and the office's sign-in codes and
 * receipts come out of the same allowance. Raise REMINDER_EMAILS_PER_DAY after moving to a bigger email plan.
 */
export const reminderCap = () => { const n = Number(process.env.REMINDER_EMAILS_PER_DAY || 60); return Number.isInteger(n) && n >= 0 ? n : 60; };
const dayKey = (today: string) => `rentmail-day:${today}:`;
export const remindersSentToday = () => db.marker.count({ where: { key: { startsWith: dayKey(kampalaToday()) } } });

const sum = (cs: Open[]) => cs.reduce((t, c) => t + c.amount - c.paid, 0);

/** The message staff send from their own WhatsApp. They can change it before sending. */
export function whatsappText(o: { name: string; where: string; open: Open[]; today: string }) {
  const late = o.open.filter((c) => ymd(c.dueDate) < o.today), next = o.open.filter((c) => ymd(c.dueDate) >= o.today);
  const first = (cs: Open[]) => fmtDate(ymd(cs.reduce((a, c) => (c.dueDate < a.dueDate ? c : a)).dueDate));
  const what = late.length ? `${ugx(sum(late))} is overdue, since ${first(late)}` : `${ugx(sum(next))} is due on ${first(next)}`;
  return `Hello ${o.name.split(" ")[0]}, this is CasaVilla about your home at ${o.where}. ${what}. If you have already paid, please send us the details so we can check. Thank you.`;
}
export const whatsappHref = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

/**
 * Rent reminders by email: 3 days before, on the day, then 3 and 7 days late. One email per tenant a day however many
 * things they owe, each stage once, in the daytime only. A tenant the office added who hasn't been invited to sign in
 * yet gets none (the office chose not to email them).
 */
export async function emailRentReminders(now = new Date()) {
  const hour = (now.getUTCHours() + 3) % 24;
  if (hour < 8 || hour >= 18 || !mailConfigured()) return 0;
  const today = kampalaToday(), day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000);
  const leases = await db.lease.findMany({
    where: {
      status: "active", landlord: { remindTenants: true }, tenant: { status: "active", messageOptIn: true, email: { not: null } },
      charges: { some: { status: { not: "paid" }, dueDate: { gte: day(-30), lte: day(3) } } },
    },
    select: {
      id: true, tenant: { select: { name: true, email: true, passwordHash: true } }, unit: { select: { label: true, property: { select: { name: true } } } },
      charges: { where: { status: { not: "paid" }, dueDate: { lte: day(3) } }, orderBy: { dueDate: "asc" }, select: { id: true, description: true, amount: true, paid: true, dueDate: true } },
    },
  });
  // Due today goes first: it has only today, while the others have a few days.
  const rows = leases.map((l) => {
    const open = l.charges.filter((c) => c.amount > c.paid);
    const stages = open.map((c) => ({ id: c.id, stage: reminderStage(daysBetween(today, ymd(c.dueDate))) })).filter((s) => s.stage);
    return { l, open, stages, first: stages.some((s) => s.stage === "due0") ? 0 : 1 };
  }).filter((r) => r.stages.length).sort((a, b) => a.first - b.first);

  let left = reminderCap() - await remindersSentToday(), n = 0;
  for (const { l, open, stages } of rows) {
    if (left <= 0) break;
    const { tenant } = l, isNew = tenant.passwordHash === NO_PASSWORD;
    if (isNew && !(await db.emailOutbox.findFirst({ where: { toEmail: tenant.email!, subject: INVITE_SUBJECT }, select: { id: true } }))) continue;
    const keys = stages.map((s) => ({ key: `rentmail:${s.stage}:${s.id}` }));
    if (await db.marker.count({ where: { key: { in: keys.map((k) => k.key) } } }) === keys.length) continue;
    // The day's marker is claimed first, so two checks at once can't both send.
    if (!(await db.marker.createMany({ data: [{ key: `${dayKey(today)}${l.id}` }], skipDuplicates: true })).count) continue;
    const late = open.filter((c) => ymd(c.dueDate) < today), total = sum(open), where = `${l.unit.property.name} · ${l.unit.label}`;
    const subject = late.length ? `Rent reminder: ${ugx(sum(late))} is overdue` : `Rent reminder: ${ugx(total)} is due ${ymd(open[0].dueDate) === today ? "today" : `on ${fmtDate(ymd(open[0].dueDate))}`}`;
    const canPay = provider !== "sandbox";
    await queueEmail({
      to: tenant.email, subject,
      html: emailHtml({
        title: late.length ? "Your rent is overdue" : "Your rent is due soon",
        lines: [
          `Hello ${tenant.name.split(" ")[0]},`,
          `This is what you owe for ${where}:`,
          ...open.map((c) => `${c.description}: ${ugx(c.amount - c.paid)}, ${ymd(c.dueDate) < today ? "was due" : "due"} ${fmtDate(ymd(c.dueDate))}`),
          ...(open.length > 1 ? [`Total: ${ugx(total)}`] : []),
          isNew ? "To see your rent and receipts in the app, choose your password with the button below." : canPay ? "You can pay with Mobile Money in the app." : "You can see your rent and receipts in the app.",
          "If you have already paid, or you need to talk about it, please contact the CasaVilla office.",
        ],
        button: isNew ? { label: "Choose your password", href: `${SITE}/forgot` } : { label: canPay ? "Pay rent" : "See my rent", href: `${SITE}/tenant/rent` },
        footer: `${isNew ? "To stop these reminders, tell the CasaVilla office." : "To stop these reminders, open Profile, then Reminders, in the app."} CasaVilla Property Management · Rubaga Road, Kampala`,
      }),
    });
    await db.marker.createMany({ data: keys, skipDuplicates: true });
    await audit(null, "rent.reminder_email", "lease", l.id, `${tenant.name}: ${ugx(total)}`);
    left--; n++;
  }
  return n;
}

/** The latest reminder for each lease, by email or by someone in the office. */
export async function lastReminders(leaseIds: number[]) {
  if (!leaseIds.length) return new Map<number, string>();
  const rows = await db.auditLog.findMany({
    where: { entity: "lease", entityId: { in: leaseIds }, action: { in: ["rent.reminder_email", "rent.reminder_whatsapp"] } },
    orderBy: [{ entityId: "asc" }, { createdAt: "desc" }], distinct: ["entityId"], select: { entityId: true, action: true, createdAt: true, actorName: true },
  });
  const today = kampalaToday();
  return new Map(rows.map((r) => {
    const d = daysBetween(ymd(new Date(r.createdAt.getTime() + 3 * 3600000)), today);
    return [r.entityId!, `${r.action === "rent.reminder_email" ? "Emailed" : "WhatsApp"} ${d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`}${r.actorName && r.action === "rent.reminder_whatsapp" ? ` by ${r.actorName.split(" ")[0]}` : ""}`];
  }));
}
