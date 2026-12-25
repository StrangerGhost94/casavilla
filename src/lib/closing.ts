import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/db";
import { systemScope } from "@/db/track";
import { audit } from "@/lib/audit";
import { fmtDateTime } from "@/lib/format";
import { notify, notifyManagers } from "@/lib/notify";
import { sameHome } from "@/lib/unit-kind";

/**
 * A request only makes sense while the thing it is about is still there. This is the one place that says when a
 * viewing, application, connect request, repair, approval or order has nothing left to act on, closes it, and tells
 * the person who is waiting. It looks at how things stand now, not at what just happened, so a new way of taking a
 * home down can't forget a step. Run after anything that takes something away, and hourly as a safety net.
 */
const OPEN_VIEWING = ["requested", "proposed", "confirmed"];
const DAY = 86_400_000;
/** Only requests made by these people; everyone's when left out. */
type By = { in: number[] };

/** Viewings the office still has to answer: a time that has passed can't be confirmed any more. */
export const viewingsToAnswer = (): Prisma.ViewingWhereInput => ({ status: "requested", at: { gt: new Date() } });

/** Homes nobody can rent by the month now, whatever the listing says. */
const GONE: Prisma.UnitWhereInput = { OR: [{ status: "occupied" }, { mode: "short" }, { property: { archivedAt: { not: null } } }, { property: { landlord: { status: { not: "active" } } } }] };
const SALE_GONE: Prisma.SaleListingWhereInput = { OR: [{ status: { in: ["withdrawn", "sold", "rejected", "expired"] } }, { owner: { status: { not: "active" } } }] };

async function closeViewings(by?: By) {
  const now = new Date();
  const rows = await db.viewing.findMany({
    where: { requesterId: by, OR: [
      { status: { in: OPEN_VIEWING }, at: { gt: now }, OR: [{ unit: GONE }, { saleListing: SALE_GONE }, { requester: { status: "suspended" } }] },
      // Taken off the market by hand: times nobody agreed to yet are closed. One already confirmed stands until the office cancels it.
      { status: { in: ["requested", "proposed"] }, at: { gt: now }, unit: { listed: false } },
      { status: { in: ["requested", "proposed"] }, at: { lte: now } },
    ] },
    include: { unit: { select: { label: true, property: { select: { name: true } }, leases: { where: { status: "active" }, select: { tenantId: true } } } }, saleListing: { select: { title: true } }, requester: { select: { status: true } } },
  });
  let n = 0;
  for (const v of rows) {
    const what = v.unit ? `${v.unit.property.name} · ${v.unit.label}` : v.saleListing?.title ?? "the home";
    const late = v.at <= now, hostNote = late ? "The time passed before it was agreed" : "The home is no longer available";
    const done = await db.viewing.updateMany({ where: { id: v.id, status: v.status, at: v.at }, data: { status: late ? "declined" : "cancelled", hostNote } });
    if (!done.count) continue;
    n++;
    await audit(null, "viewing.closed", "viewing", v.id, `${what}: ${hostNote.toLowerCase()}`);
    const theirs = v.unit?.leases.some((l) => l.tenantId === v.requesterId); // they got the home
    if (v.requester.status !== "active" || theirs || v.at.getTime() < now.getTime() - 3 * DAY) continue;
    await notify(v.requesterId, late ? `The time to view ${what} (${fmtDateTime(v.at)}) passed before it was agreed. Choose another time if you're still interested.`
      : `Your viewing of ${what} on ${fmtDateTime(v.at)} is cancelled: the home is no longer available.`, "/viewings");
  }
  return n;
}

async function closeApplications(by?: By) {
  const rows = await db.application.findMany({
    // One for a home that is only unlisted stays: the office often takes a home down while it chooses between applicants.
    where: { tenantId: by, status: "pending", OR: [{ unit: GONE }, { tenant: { status: "suspended" } }] },
    include: { unit: { select: { label: true, property: { select: { name: true } } } }, tenant: { select: { status: true } } },
  });
  let n = 0;
  for (const a of rows) {
    const out = a.tenant.status !== "active", what = `${a.unit.property.name} · ${a.unit.label}`;
    if (!(await db.application.updateMany({ where: { id: a.id, unitId: a.unitId, status: "pending" }, data: { status: out ? "withdrawn" : "rejected" } })).count) continue;
    n++;
    await audit(null, "application.closed", "application", a.id, `${what}: ${out ? "the applicant's account is suspended" : "the home is no longer available"}`);
    if (!out) await notify(a.tenantId, `${what}, which you applied for, is no longer available. Similar homes are still open.`, "/listings");
  }
  return n;
}

async function closeLinks(by?: By) {
  const rows = await db.tenantLink.findMany({
    where: { tenantId: by, status: "pending", OR: [{ tenant: { status: "suspended" } }, { landlord: { status: "suspended" } }, { tenant: { tenantLeases: { some: { status: "active" } } } }] },
    include: { tenant: { select: { status: true, name: true } }, landlord: { select: { status: true } } },
  });
  let n = 0;
  for (const l of rows) {
    if (!(await db.tenantLink.updateMany({ where: { id: l.id, status: "pending" }, data: { status: "cancelled", decidedAt: new Date() } })).count) continue;
    n++;
    await audit(null, "link.closed", "tenant_link", l.id, l.tenant.name);
    if (l.tenant.status === "active" && l.landlord?.status === "suspended") await notify(l.tenantId, "CasaVilla can't connect you to your landlord right now. Please contact the CasaVilla office.", "/tenant");
  }
  return n;
}

/** Repairs nobody has taken, at a property that was removed. (One a provider has taken stops the property being removed.) */
async function closeJobs(by?: By) {
  const rows = await db.job.findMany({ where: { requesterId: by, providerId: null, status: { notIn: ["done", "cancelled"] }, property: { archivedAt: { not: null } } }, include: { requester: { select: { role: true } } } });
  let n = 0;
  for (const j of rows) {
    if (!(await db.job.updateMany({ where: { id: j.id, status: j.status, providerId: null }, data: { status: "cancelled" } })).count) continue;
    n++;
    await audit(null, "job.closed", "job", j.id, `${j.title}: the property was removed`);
    await notify(j.requesterId, `"${j.title}" was closed because CasaVilla no longer manages the property.`, j.requester.role === "manager" ? `/manager/jobs/${j.id}` : `/tenant/requests/${j.id}`);
  }
  return n;
}

/** Approvals that could only fail now, because what they were about has changed (see `carryOut` in approvals.ts). */
async function closeApprovals(by?: By) {
  type P = { chargeId?: number; leaseId?: number; amount?: number; paymentId?: number; landlordId?: number; userId?: number; restore?: boolean; from?: string };
  let n = 0;
  for (const r of await db.approvalRequest.findMany({ where: { requestedById: by, status: "pending" } })) {
    const p = r.payload as P;
    let why = "";
    if (r.kind === "waive") {
      const c = await db.charge.findUnique({ where: { id: p.chargeId ?? 0 }, select: { amount: true, paid: true } });
      if (!c) why = "the charge no longer exists"; else if (c.paid >= c.amount) why = "the charge is already paid";
    } else if (r.kind === "refund") {
      const l = await db.lease.findUnique({ where: { id: p.leaseId ?? 0 }, select: { settlement: true } });
      if (l?.settlement !== p.amount) why = "the refund due has changed";
    } else if (r.kind === "reverse") {
      const x = await db.payment.findUnique({ where: { id: p.paymentId ?? 0 }, select: { status: true } });
      if (x?.status !== "success") why = "the payment was already cancelled";
    } else if (r.kind === "landlord") {
      const u = await db.user.findUnique({ where: { id: p.landlordId ?? 0 }, select: { status: true, approvedAt: true } });
      if (!u || u.approvedAt || u.status !== p.from) why = "the landlord's account has changed";
    } else if (r.kind === "super_admin") {
      const u = await db.user.findUnique({ where: { id: p.userId ?? 0 }, select: { status: true, superAdmin: true } });
      if (!u || (p.restore ? u.status !== "suspended" || !u.superAdmin : u.status !== "active" || u.superAdmin)) why = "the account has changed";
    }
    if (!why || !(await db.approvalRequest.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "cancelled", decidedAt: new Date(), decisionNote: `Closed: ${why}` } })).count) continue;
    n++;
    await audit(null, "approval.closed", r.entity, r.entityId, `${r.summary}: ${why}`);
    await notify(r.requestedById, `Your request was closed because ${why}: ${r.summary}. Ask again if it's still needed.`, "/manager/approvals");
  }
  return n;
}

/** Shop orders a suspended seller never confirmed: the stock goes back and the buyer is told. */
async function closeOrders(by?: By) {
  let n = 0;
  for (const o of await db.order.findMany({ where: { buyerId: by, status: "placed", provider: { status: "suspended" } }, include: { product: { select: { name: true } } } })) {
    const done = await db.$transaction(async (tx) => {
      const r = await tx.order.updateMany({ where: { id: o.id, status: "placed" }, data: { status: "cancelled" } });
      if (r.count) await tx.product.update({ where: { id: o.productId }, data: { stock: { increment: o.quantity } } });
      return r.count;
    });
    if (!done) continue;
    n++;
    await audit(null, "order.closed", "order", o.id, "the seller is no longer on CasaVilla");
    await notify(o.buyerId, `Your order #${o.id} (${o.product.name}) was cancelled: the seller is no longer on CasaVilla.`, "/orders");
  }
  return n;
}

/** Closes everything that has nothing left to act on. Never fails the action that called it; the hourly run tries again. */
export async function closeDeadRequests(only?: number[]) {
  return systemScope.run(true, async () => {
    let n = 0;
    for (const f of [closeViewings, closeApplications, closeLinks, closeJobs, closeApprovals, closeOrders]) {
      try { n += await f(only && { in: only }); } catch (e) { console.error(`closing: ${f.name}`, e); }
    }
    return n;
  });
}

/** Who is waiting on something about to be deleted for good (their requests go with it). Read before, `tellGone` after. */
export async function waitingOn(o: { unitIds?: number[]; saleListingId?: number }) {
  const [views, apps] = await Promise.all([
    db.viewing.findMany({ where: { status: { in: OPEN_VIEWING }, at: { gt: new Date() }, ...(o.unitIds ? { unitId: { in: o.unitIds } } : { saleListingId: o.saleListingId ?? 0 }) }, select: { requesterId: true } }),
    o.unitIds ? db.application.findMany({ where: { status: "pending", unitId: { in: o.unitIds } }, select: { tenantId: true } }) : [],
  ]);
  return [...new Set([...views.map((v) => v.requesterId), ...apps.map((a) => a.tenantId)])];
}
export async function tellGone(people: number[], what: string) {
  for (const p of people) await notify(p, `${what}, which you asked about, is no longer available, so your request is closed. Similar homes are still open.`, "/listings");
}

/** One unit is being deleted while another exactly like it is free: whoever asked for it keeps their place there. */
export async function moveToTwin(tx: Prisma.TransactionClient, unit: Parameters<typeof sameHome>[0] & { id: number }) {
  const free = await tx.unit.findFirst({ where: { ...sameHome(unit), id: { not: unit.id }, listed: true, status: "vacant" }, orderBy: { id: "asc" }, select: { id: true } });
  if (!free) return;
  const there = await tx.application.findMany({ where: { status: "pending", unitId: free.id }, select: { tenantId: true } });
  await tx.application.updateMany({ where: { unitId: unit.id, status: "pending", tenantId: { notIn: there.map((a) => a.tenantId) } }, data: { unitId: free.id } });
  await tx.viewing.updateMany({ where: { unitId: unit.id, status: { in: OPEN_VIEWING }, at: { gt: new Date() } }, data: { unitId: free.id } });
}

/** Things a suspended person leaves behind that need someone in the office to decide, not a rule. */
export async function flagLeftBehind(u: { id: number; name: string; role: string }) {
  const [stays, orders] = await Promise.all([
    db.booking.count({ where: { status: "confirmed", checkOut: { gt: new Date() }, unit: { property: { landlordId: u.id } } } }),
    db.order.count({ where: { providerId: u.id, status: "confirmed" } }),
  ]);
  if (stays) await notifyManagers(`${u.name} was suspended with ${stays} short stay${stays === 1 ? "" : "s"} still booked at their homes. Contact the guest${stays === 1 ? "" : "s"}.`, `/manager/people/${u.id}`, undefined, { important: true });
  if (orders) await notifyManagers(`${u.name} was suspended with ${orders} confirmed shop order${orders === 1 ? "" : "s"} not delivered. Contact the buyer${orders === 1 ? "" : "s"}.`, `/manager/people/${u.id}`, undefined, { important: true });
}
