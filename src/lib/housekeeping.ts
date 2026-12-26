import "server-only";
import { systemScope } from "@/db/track";
import { db } from "@/db";
import { ensureChargesFor, expireStalePayments } from "./billing";
import { recordError } from "./app-errors";
import { managerIds, notifyAll, notifyOnce, type Note } from "./notify";
import { fmtDate, kampalaToday, ugx, ymd, daysBetween } from "./format";
import { sendQueuedEmails } from "./mail";
import { emailRentReminders } from "./rent-reminders";
import { reminderStage } from "./reminder-stage";
export { reminderStage };
import { appUrl, queueMessage, sendQueuedMessages } from "./messaging";
import { expireStaleBookings } from "./stays";
import { expireStaleBuildPayments } from "./build-sites";
import { followCreditNotes, retryEfris } from "./efris";
import { taxReminders } from "./tax";
import { refreshUsdRate } from "./fx";
import { morningSummaries } from "./morning";
import { closeDeadRequests } from "./closing";
import { tellSearchEngines } from "./indexnow";
import { SIGN_INS_KEPT_DAYS } from "./sign-ins";
import { alertHref, matchesAfter, type AlertKind, type AlertParams } from "./saved";

/**
 * Background routine that keeps the system moving without anyone pressing a button:
 * rent charges and late fees, expired payment requests, rent and lease reminders, and repair escalations.
 * Runs at most once an hour (a timer in instrumentation.ts, or whoever opens the app first); every reminder is sent only once.
 */
export function runHousekeeping(force = false) {
  // Background work: not recorded as the change of whoever happened to open a page.
  return systemScope.run(true, () => sweep(force));
}

async function sweep(force: boolean) {
  const hour = new Date().toISOString().slice(0, 13);
  if (!force) {
    const claimed = await db.marker.createMany({ data: [{ key: `sweep:${hour}` }], skipDuplicates: true });
    if (claimed.count === 0) return null;
  }
  const out = { charges: 0, expired: 0, reminders: 0, escalations: 0 };
  // Each step stands alone: a problem in one is reported and the rest still run.
  const step = async (name: string, f: () => Promise<unknown>) => {
    try { await f(); } catch (e) { console.error(`housekeeping: ${name}`, e); await recordError(e, `background: ${name}`); }
  };
  await step("rent charges", () => ensureChargesFor("all"));
  await step("expired payments", async () => { out.expired = await expireStalePayments(); });
  await step("rent reminders", async () => { out.reminders += await rentReminders(); });
  await step("rent emails", async () => { out.reminders += await emailRentReminders(); });
  await step("lease reminders", async () => { out.reminders += await leaseReminders(); });
  await step("moving out", async () => { out.reminders += await leavingReminders(); });
  await step("repair follow-up", async () => { out.escalations += await jobEscalations(); });
  await step("stock alerts", async () => { out.escalations += await stockAlerts(); });
  await step("bookings", expireStaleBookings);
  await step("build payments", expireStaleBuildPayments);
  await step("morning summary", () => morningSummaries());
  await step("messages", () => sendQueuedMessages());
  await step("EFRIS receipts", () => retryEfris());
  await step("EFRIS credit notes", () => followCreditNotes());
  await step("search alerts", searchAlerts);
  await step("viewing reminders", viewingReminders);
  await step("visit reminders", visitReminders);
  await step("tax reminder", taxReminders);
  await step("dollar rate", () => refreshUsdRate());
  await step("listing expiry", expireAgentListings);
  await step("search engines", () => tellSearchEngines());
  await step("closed requests", () => closeDeadRequests());
  // Near the end: a long queue takes a minute or two and shouldn't hold the rest up.
  await step("email", () => sendQueuedEmails(150));
  await step("tidy up", async () => {
    await db.marker.deleteMany({ where: { OR: [{ key: { startsWith: "sweep:" } }, { key: { startsWith: "morning:" } }, { key: { startsWith: "todo:" } }, { key: { startsWith: "indexnow-day:" } }, { key: { startsWith: "rentmail-day:" } }], createdAt: { lt: new Date(Date.now() - 7 * 86400000) } } });
    await db.signIn.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - SIGN_INS_KEPT_DAYS * 86400000) } } });
    await db.appError.deleteMany({ where: { lastAt: { lt: new Date(Date.now() - 90 * 86400000) } } });
  });
  return out;
}

/** One reminder on the list; the whole list is sent together, and each only ever once. */
const note = (key: string, userId: Note["userId"], message: string, link?: string, o: { important?: boolean } = {}): Note => ({ key, userId, message, link, ...o });

async function rentReminders() {
  const today = kampalaToday();
  // A week ahead: an early heads-up, then 3 days before, then on the day (app + phone notifications).
  const soon = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86400000);
  const managers = await managerIds();
  const open = await db.charge.findMany({
    where: { status: { not: "paid" }, dueDate: { lte: soon }, lease: { status: "active" } },
    include: { lease: { include: { tenant: { select: { name: true } }, landlord: { select: { remindTenants: true } }, unit: { select: { label: true, property: { select: { name: true } } } } } } },
  });
  let n = 0;
  const notes: Note[] = [];
  for (const c of open) {
    const owed = c.amount - c.paid;
    const days = daysBetween(today, ymd(c.dueDate));
    const where = `${c.lease.unit.property.name} · ${c.lease.unit.label}`;
    const pay = `/tenant/pay/${c.id}`;
    // WhatsApp / SMS, once per stage — only if the landlord has reminders on (and the tenant agreed to messages).
    const stage = reminderStage(days);
    if (stage && c.lease.landlord.remindTenants && owed > 0) {
      const when = stage === "due3" ? `is due on ${fmtDate(c.dueDate)}` : stage === "due0" ? "is due today" : `was due on ${fmtDate(c.dueDate)} (${-days} days ago)`;
      const first = c.lease.tenant.name.split(" ")[0];
      const what = `${c.description} (${where})`;
      const link = appUrl(pay);
      if (await queueMessage({
        userId: c.lease.tenantId, kind: "reminder", dedupeKey: `rent-${stage}:${c.id}`,
        params: [first, ugx(owed), what, when, link],
        text: `Hello ${first}, ${ugx(owed)} for ${what} ${when}. Pay with Mobile Money: ${link} — CasaVilla`,
      })) n++;
    }
    if (days >= 0) {
      if (owed <= 0) continue;
      const [key, msg] = days === 0
        ? [`due0:${c.id}`, `Rent reminder: ${c.description}, ${ugx(owed)}, is due today. Tap to pay with Mobile Money.`]
        : days <= 3
          ? [`due:${c.id}`, `Rent reminder: ${c.description}, ${ugx(owed)}, is due in ${days} day${days === 1 ? "" : "s"} (${fmtDate(c.dueDate)}). Pay early with Mobile Money.`]
          : [`due7:${c.id}`, `Heads-up: ${c.description}, ${ugx(owed)}, is due on ${fmtDate(c.dueDate)}, in ${days} days.`];
      notes.push(note(key, c.lease.tenantId, msg, pay));
      continue;
    }
    notes.push(note(`late:${c.id}`, c.lease.tenantId, `${c.description} is overdue — ${ugx(owed)} outstanding. Please pay as soon as you can.`, pay));
    if (-days >= 3) notes.push(note(`late-l:${c.id}`, c.lease.landlordId, `${c.lease.tenant.name} (${where}) is ${-days} days late on ${c.description.toLowerCase()} — ${ugx(owed)}.`, `/landlord/tenants/${c.leaseId}`));
    if (-days >= 30) for (const m of managers) {
      notes.push(note(`late30:${c.id}`, m, `Arrears over 30 days: ${c.lease.tenant.name} (${where}) owes ${ugx(owed)} on ${c.description.toLowerCase()}.`, `/manager/tenants/${c.leaseId}`, { important: true }));
    }
  }
  return n + await notifyAll(notes);
}

async function leaseReminders() {
  const today = kampalaToday();
  const leases = await db.lease.findMany({
    // Someone who is moving out isn't asked to renew.
    where: { status: "active", leavingOkAt: null, endDate: { lte: new Date(Date.parse(`${today}T00:00:00Z`) + 61 * 86400000) } },
    include: { tenant: { select: { name: true } }, unit: { select: { label: true, property: { select: { name: true } } } } },
  });
  const managers = await managerIds();
  const notes: Note[] = [];
  for (const l of leases) {
    const days = daysBetween(today, ymd(l.endDate));
    const where = `${l.unit.property.name} · ${l.unit.label}`;
    const stage = days < 0 ? "over" : days <= 7 ? "7" : days <= 30 ? "30" : "60";
    const t = days < 0
      ? `Your lease for ${where} ended on ${fmtDate(l.endDate)}. You're now month-to-month — contact CasaVilla about renewing.`
      : `Your lease for ${where} ends on ${fmtDate(l.endDate)} (${days} days). Contact CasaVilla if you'd like to renew.`;
    const what = days < 0 ? `${l.tenant.name}'s lease (${where}) has expired and is running month-to-month.` : `${l.tenant.name}'s lease (${where}) ends in ${days} days.`;
    notes.push(note(`exp${stage}:${l.id}`, l.tenantId, t, "/tenant/lease"));
    notes.push(note(`exp${stage}:${l.id}`, l.landlordId, `${what} CasaVilla will follow up.`, `/landlord/tenants/${l.id}`));
    // The office renews leases and records move-outs, so it's the office that has to know.
    for (const m of managers) notes.push(note(`exp${stage}-m:${l.id}`, m, `${what} ${days < 0 ? "Renew it or record the move-out." : "Renew it or plan for re-letting."}`, `/manager/tenants/${l.id}`));
  }
  return notifyAll(notes);
}

/** An agreed move-out: a week before, the tenant and the office; the day after, the office settles the account. */
export async function leavingReminders() {
  const today = kampalaToday();
  const leases = await db.lease.findMany({
    where: { status: "active", leavingOkAt: { not: null }, leavingOn: { lte: new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86400000) } },
    include: { tenant: { select: { name: true } }, unit: { select: { label: true, property: { select: { name: true } } } } },
  });
  if (!leases.length) return 0;
  const managers = await managerIds();
  const notes: Note[] = [];
  for (const l of leases) {
    const on = ymd(l.leavingOn!), days = daysBetween(today, on), where = `${l.unit.property.name} · ${l.unit.label}`, link = `/manager/tenants/${l.id}`;
    if (days >= 0) notes.push(note(`leave7:${l.id}:${on}`, l.tenantId, `You are moving out of ${where} on ${fmtDate(on)}. The CasaVilla office will check the home with you and settle your account.`, "/tenant/lease"));
    for (const m of managers) notes.push(days >= 0
      ? note(`leave7-m:${l.id}:${on}`, m, `${l.tenant.name} moves out of ${where} on ${fmtDate(on)}. Plan the move-out inspection.`, link)
      : note(`left-m:${l.id}:${on}`, m, `${l.tenant.name} was due to move out of ${where} on ${fmtDate(on)}. End the lease and settle, or change the date.`, link, { important: true }));
  }
  return notifyAll(notes);
}

/** The day before a booked visit: a reminder to the provider and to whoever booked it. */
async function visitReminders() {
  const tomorrow = new Date(Date.parse(`${kampalaToday()}T00:00:00Z`) + 86400000);
  const jobs = await db.job.findMany({ where: { status: "accepted", scheduledFor: tomorrow }, include: { requester: { select: { role: true } } } });
  const notes: Note[] = [];
  for (const j of jobs) {
    const key = `visit:${j.id}:${ymd(tomorrow)}`, msg = `Tomorrow: "${j.title}".`;
    notes.push(note(`${key}:p`, j.providerId, msg, `/provider/jobs/${j.id}`, { important: true }));
    notes.push(note(`${key}:c`, j.requesterId, msg, j.requester.role === "manager" ? `/manager/jobs/${j.id}` : `/tenant/requests/${j.id}`));
  }
  await notifyAll(notes);
}

async function jobEscalations() {
  const now = Date.now();
  const hours = (d: Date) => (now - d.getTime()) / 3600000;
  const managers = await managerIds();
  const jobs = await db.job.findMany({
    where: { status: { in: ["open", "assigned", "quoted"] } },
    include: { provider: { select: { businessName: true, name: true } }, property: { select: { name: true } } },
  });
  const notes: Note[] = [];
  for (const j of jobs) {
    const at = j.property?.name ? ` at ${j.property.name}` : "";
    const link = `/manager/jobs/${j.id}`;
    const tell = (key: string, msg: string, important = false) => { for (const m of managers) notes.push(note(key, m, msg, link, { important })); };
    if (j.status === "open" && j.priority === "urgent" && hours(j.createdAt) >= 2) tell(`esc-urgent:${j.id}`, `URGENT repair still unassigned after ${Math.floor(hours(j.createdAt))}h: "${j.title}"${at}.`, true);
    else if (j.status === "open" && hours(j.createdAt) >= 48) tell(`esc-open:${j.id}`, `Repair waiting 2+ days for a provider: "${j.title}"${at}.`);
    if (j.status === "assigned" && j.assignedAt && hours(j.assignedAt) >= 24) {
      const who = j.provider?.businessName || j.provider?.name || "The provider";
      tell(`esc-assigned:${j.id}:${j.assignedAt.getTime()}`, `${who} hasn't responded to "${j.title}"${at} in 24h. Consider reassigning.`);
      notes.push(note(`nudge:${j.id}:${j.assignedAt.getTime()}`, j.providerId, `Reminder: please accept or decline "${j.title}"${at}.`, `/provider/jobs/${j.id}`, { important: true }));
    }
    // CasaVilla approves quotes on the owner's behalf.
    if (j.status === "quoted" && hours(j.updatedAt) >= 48 && j.landlordId) {
      tell(`quote-wait:${j.id}:${j.quote}`, `A quote of ${ugx(j.quote)} for "${j.title}" has waited 48h for approval.`);
    }
  }
  return notifyAll(notes);
}

async function stockAlerts() {
  const low = await db.product.findMany({ where: { active: true, stock: { lte: 2 } }, select: { id: true, name: true, stock: true, providerId: true } });
  const notes: Note[] = [];
  for (const p of low) {
    const msg = p.stock === 0 ? `${p.name} is sold out — restock it so buyers can order again.` : `Only ${p.stock} ${p.name} left in stock.`;
    notes.push(note(`stock:${p.id}:${p.stock}`, p.providerId, msg, "/provider/products"));
  }
  return notifyAll(notes);
}


/** Saved searches: tell people about listings that are new since last time (one notification per batch). */
async function searchAlerts() {
  const alerts = await db.searchAlert.findMany({ orderBy: { id: "asc" }, take: 500 });
  let n = 0;
  for (const a of alerts) {
    const kind = a.kind as AlertKind, p = a.params as AlertParams;
    const looked = new Date();
    const ids = await matchesAfter(kind, p, a.lastSeenId, a.userId, a.lastSeenAt).catch(() => []);
    if (!ids.length) continue;
    const top = Math.max(...ids, a.lastSeenId);
    const what = kind === "sale" ? (ids.length === 1 ? "listing" : "listings") : ids.length === 1 ? "home" : "homes";
    const link = ids.length === 1 ? `/${kind === "rent" ? "listings" : kind}/${ids[0]}` : alertHref(kind, p);
    if (await notifyOnce(`alert:${a.id}:${[...ids].sort((x, y) => x - y).join(",").slice(0, 120)}`, a.userId, `${ids.length} new ${what} for your alert “${a.label}”.`, link)) n++;
    await db.searchAlert.update({ where: { id: a.id }, data: { lastSeenId: top, lastSeenAt: looked } });
  }
  return n;
}

/** Confirmed viewings: a reminder to whoever booked it and to the office (which shows the home, not its owner) the day before (within 24 hours) and again about 2 hours before. */
async function viewingReminders() {
  const now = Date.now();
  const soon = await db.viewing.findMany({
    where: { status: "confirmed", at: { gt: new Date(now), lt: new Date(now + 24 * 3600_000) } },
    include: { unit: { select: { label: true, property: { select: { name: true } } } }, saleListing: { select: { title: true } } },
  });
  let n = 0;
  const office = soon.length ? await managerIds() : [];
  for (const v of soon) {
    const what = v.unit ? `${v.unit.property.name} · ${v.unit.label}` : v.saleListing?.title ?? "a home";
    const time = v.at.toLocaleString("en-GB", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Kampala" });
    const stage = v.at.getTime() - now <= 2.5 * 3600_000 ? "2h" : "day";
    const msg = stage === "2h" ? `Viewing soon: ${what} at ${time}.` : `Reminder: viewing of ${what} on ${time}.`;
    for (const who of new Set([v.requesterId, ...office])) if (await notifyOnce(`view-${stage}:${v.id}`, who, msg, "/viewings")) n++;
  }
  return n;
}
/** Agents' listings come down after 90 days unless renewed; the agent is warned a week before and told when it happens. */
async function expireAgentListings() {
  const now = new Date();
  const soon = await db.saleListing.findMany({ where: { status: { in: ["active", "under_offer"] }, expiresAt: { gt: now, lt: new Date(now.getTime() + 7 * 86400000) } }, select: { id: true, ownerId: true, title: true, expiresAt: true } });
  for (const l of soon) await notifyOnce(`listing-expiring:${l.id}:${ymd(l.expiresAt!)}`, l.ownerId, `"${l.title}" comes down on ${fmtDate(l.expiresAt!)}. Renew it if it's still for sale.`, `/agent/sale/${l.id}`);
  const gone = await db.saleListing.findMany({ where: { status: { in: ["active", "under_offer"] }, expiresAt: { lte: now } }, select: { id: true, ownerId: true, title: true } });
  for (const l of gone) {
    const n = await db.saleListing.updateMany({ where: { id: l.id, status: { in: ["active", "under_offer"] } }, data: { status: "expired" } });
    if (n.count) await notifyOnce(`listing-expired:${l.id}:${kampalaToday()}`, l.ownerId, `"${l.title}" has expired and is no longer public. Renew it if it's still for sale.`, `/agent/sale/${l.id}`);
  }
  return gone.length;
}
