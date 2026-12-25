import "server-only";
import { Prisma } from "@prisma/client";
import { db, type User } from "@/db";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { reversePayment, waiveCharge } from "@/lib/billing";
import { ugx } from "@/lib/format";
import { landlordCodeFor } from "@/lib/landlord-code";

/**
 * Four eyes: waivers, refunds, reversals, new landlords and new super admins are asked for by one person and only happen when a different super
 * admin approves. Both sign with their password, and both steps are in the audit trail.
 */
export const KINDS = {
  waive: "Waive a charge",
  refund: "Mark a refund paid",
  reverse: "Reverse a cash or bank payment",
  landlord: "Approve a new landlord",
  super_admin: "Give super admin access",
} as const;
export type Kind = keyof typeof KINDS;
/** Both signatures count as approvals (1 of 2, 2 of 2), so both people must be super admins when it goes through. */
export const needsTwoDirectors = (kind: string) => kind === "landlord" || kind === "super_admin";

type Payload = { bookingId?: number; ref?: string; chargeId?: number; amount?: number; leaseId?: number; method?: string; paymentId?: number; landlordId?: number; userId?: number; restore?: boolean; commissionPct?: number; from?: "pending" | "suspended"; checklist?: string[] };

export async function superAdminIds(except?: number) {
  return (await db.user.findMany({ where: { role: "manager", superAdmin: true, status: "active", ...(except ? { id: { not: except } } : {}) }, select: { id: true } })).map((u) => u.id);
}

/**
 * Asks for someone to become a super admin again or for the first time. Nothing changes until another super admin
 * approves. Only the very first super admin may add one alone: if there was ever another, removing them and then
 * appointing a new "second" person would get round the rule, so that needs Eliherd Engineers.
 */
export async function askForSuperAdmin(me: User, u: { id: number; name: string; email: string | null }, reason: string, restore = false): Promise<{ done: "asked" | "alone" } | { error: string }> {
  if ((await superAdminIds(me.id)).filter((x) => x !== u.id).length) {
    const r = await requestApproval(me, { kind: "super_admin", entity: "user", entityId: u.id, summary: `${restore ? "Reactivate super admin" : "Make super admin:"} ${u.name}`, payload: { userId: u.id, restore }, reason });
    return r.ok ? { done: "asked" } : { error: r.error };
  }
  // Someone who was already approved as a super admin may come back; that adds nobody new.
  if (restore) return { done: "alone" };
  const others = await db.user.count({ where: { role: "manager", superAdmin: true, id: { not: me.id } } });
  const before = await db.auditLog.count({ where: { action: { in: ["user.super_admin_created", "user.super_admin_on", "user.super_admin_off"] } } });
  if (others || before) return { error: "Adding a super admin needs two super admins, and you are the only active one. Reactivate the other one, or contact Eliherd Engineers" };
  return { done: "alone" };
}

/** Creates the request (one open request per thing). Returns an error message, or null when it was sent. */
export async function requestApproval(me: User, o: { kind: Kind; entity: string; entityId: number; summary: string; payload: Payload; reason: string }) {
  try {
    const r = await db.approvalRequest.create({ data: { kind: o.kind, entity: o.entity, entityId: o.entityId, summary: o.summary, payload: o.payload, reason: o.reason, requestedById: me.id } });
    await audit(me.id, `approval.requested`, o.entity, o.entityId, `${KINDS[o.kind]}: ${o.summary}`, db, { reason: o.reason, signed: true, ...(o.payload.checklist ? { after: { commissionPct: o.payload.commissionPct ?? 0, checklist: o.payload.checklist } } : {}) });
    for (const id of await superAdminIds(me.id)) await notify(id, needsTwoDirectors(o.kind) ? `${me.name} approved (1 of 2). Your approval is needed: ${o.summary}` : `${me.name} asks you to approve: ${o.summary}`, `/manager/approvals`, { important: true });
    return { ok: true as const, id: r.id };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false as const, error: "There is already a request waiting for this. See Approvals." };
    throw e;
  }
}

/** Carries out an approved request. Throws a plain-language reason if it can no longer be done. */
async function carryOut(kind: Kind, p: Payload, approver: User, reason: string) {
  if (kind === "waive") {
    const c = await db.charge.findUnique({ where: { id: p.chargeId ?? 0 }, include: { lease: { select: { tenantId: true } } } });
    if (!c) throw new Error("The charge no longer exists");
    const w = await waiveCharge(c.id, p.amount ?? 0, approver.id, reason, true);
    if (!w) throw new Error("Nothing is left to waive on this charge (it may have been paid)");
    await notify(c.lease.tenantId, `${ugx(w)} was waived on ${c.description}.`, "/tenant/rent");
    return;
  }
  if (kind === "refund" && p.bookingId) {
    const b = await db.booking.findUnique({ where: { id: p.bookingId } });
    if (!b || !b.refundDue || b.refundPaidAt) throw new Error("No refund is due on this booking any more");
    const done = await db.booking.updateMany({ where: { id: b.id, refundDue: p.amount, refundPaidAt: null }, data: { refundPaidAt: new Date(), refundRef: p.ref ?? null } });
    if (!done.count) throw new Error(`The refund due changed to ${ugx(b.refundDue)} since the request. Ask again`);
    await notify(b.guestId, `Your refund of ${ugx(b.refundDue)} for booking ${b.reference} has been sent${p.ref ? ` (transaction ${p.ref})` : ""}.`, `/stays/bookings/${b.id}`);
    await audit(approver.id, "booking.refund_paid", "booking", b.id, `${ugx(b.refundDue)}, transaction ${p.ref ?? "-"}`, db, { reason, signed: true });
    return;
  }
  if (kind === "refund") {
    const l = await db.lease.findUnique({ where: { id: p.leaseId ?? 0 } });
    if (!l || l.status !== "ended" || !l.settlement || l.settlement <= 0) throw new Error("No refund is due on this lease any more");
    if (l.settlement !== p.amount) throw new Error(`The refund due changed to ${ugx(l.settlement)} since the request. Ask again`);
    const done = await db.lease.updateMany({ where: { id: l.id, settlement: l.settlement }, data: { settlement: 0 } });
    if (!done.count) throw new Error("This lease was just updated. Try again");
    await notify(l.tenantId, `Your deposit refund of ${ugx(l.settlement)} has been paid (${p.method}). Your account is fully settled.`, "/tenant/lease");
    await audit(approver.id, "lease.refund_paid", "lease", l.id, `${ugx(l.settlement)} via ${p.method}`, db, { reason, signed: true });
    return;
  }
  if (kind === "landlord") {
    if (!p.landlordId || !p.from || p.commissionPct === undefined) throw new Error("The request is incomplete. Ask again");
    // Only if nothing changed since the first person checked them.
    const done = await db.user.updateMany({ where: { id: p.landlordId, role: "landlord", status: p.from, approvedAt: null }, data: { status: "active", commissionPct: p.commissionPct, approvedAt: new Date() } });
    if (!done.count) throw new Error("This landlord's account changed since the request. Check it and ask again");
    await landlordCodeFor(p.landlordId);
    await audit(approver.id, "user.active", "user", p.landlordId, `Landlord approved by two super admins, commission ${p.commissionPct}%`, db, { reason, signed: true, before: { status: p.from }, after: { status: "active", commissionPct: p.commissionPct, checklist: p.checklist ?? [] } });
    await notify(p.landlordId, "Your CasaVilla account has been approved. Welcome aboard!", "/landlord");
    return;
  }
  if (kind === "super_admin") {
    // Only if nothing changed since the first person asked.
    const done = await db.user.updateMany({ where: { id: p.userId ?? 0, role: "manager", ...(p.restore ? { status: "suspended", superAdmin: true } : { status: "active", superAdmin: false }) }, data: { status: "active", superAdmin: true } });
    if (!done.count) throw new Error("This account changed since the request. Check it and ask again");
    await audit(approver.id, "user.super_admin_on", "user", p.userId!, `${p.restore ? "Reactivated" : "Made super admin"} by two super admins`, db, { reason, signed: true, before: p.restore ? { status: "suspended" } : { superAdmin: false }, after: p.restore ? { status: "active" } : { superAdmin: true } });
    await notify(p.userId, p.restore ? "Your CasaVilla account is active again." : "You are now a CasaVilla super admin.", "/manager");
    return;
  }
  if (kind === "reverse") {
    const pay = await reversePayment(p.paymentId ?? 0, approver.id, reason);
    await notify(pay.tenantId, `Your payment of ${ugx(pay.amount)} (receipt ${pay.receiptNo}) was cancelled because it was recorded by mistake. Contact CasaVilla if you have questions.`, "/tenant/rent");
  }
}

/** A super admin decides. They can't decide their own request. Returns an error message, or null. */
export async function decide(requestId: number, approver: User, approve: boolean, note: string): Promise<string | null> {
  const r = await db.approvalRequest.findUnique({ where: { id: requestId }, include: { requestedBy: { select: { name: true, superAdmin: true, status: true } } } });
  if (!r || r.status !== "pending") return "This request was already dealt with";
  if (r.requestedById === approver.id) return "You can't approve your own request. Another super admin must";
  // Both signatures on a new landlord or super admin must be from people who are super admins now.
  if (approve && needsTwoDirectors(r.kind) && !(r.requestedBy.superAdmin && r.requestedBy.status === "active")) return `${r.requestedBy.name} is no longer a super admin. Turn this down, then start again with two super admins`;
  const claimed = await db.approvalRequest.updateMany({ where: { id: r.id, status: "pending" }, data: { status: approve ? "approved" : "rejected", decidedById: approver.id, decidedAt: new Date(), decisionNote: note } });
  if (!claimed.count) return "This request was already dealt with";
  const why = `Requested by ${r.requestedBy.name}: ${r.reason}. Approved: ${note}`;
  if (approve) {
    try {
      await carryOut(r.kind as Kind, r.payload as Payload, approver, why.slice(0, 300));
    } catch (e) {
      // Reasons we give are plain sentences; anything else is unexpected and is logged, not shown.
      const unexpected = !(e instanceof Error) || e.constructor.name.startsWith("PrismaClient");
      if (unexpected) console.error("approval carry out", r.id, e);
      const msg = unexpected ? "something went wrong, so nothing was changed. Tell Eliherd Engineers" : (e as Error).message;
      await db.approvalRequest.update({ where: { id: r.id }, data: { status: "failed", decisionNote: `${note} — not done: ${msg}` } });
      await audit(approver.id, "approval.failed", r.entity, r.entityId, `${KINDS[r.kind as Kind]}: ${r.summary} — ${msg}`, db, { reason: note, signed: true });
      return `Approved, but it couldn't be done: ${msg}`;
    }
  }
  await audit(approver.id, approve ? "approval.approved" : "approval.rejected", r.entity, r.entityId, `${KINDS[r.kind as Kind]}: ${r.summary} (asked by ${r.requestedBy.name})`, db, { reason: note, signed: true });
  await notify(r.requestedById, `${approver.name} ${approve ? "approved" : "turned down"} your request: ${r.summary}`, "/manager/approvals", { important: true });
  return null;
}
