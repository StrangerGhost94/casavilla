import "server-only";
import { randomBytes } from "crypto";
import type { Prisma } from "@prisma/client";
import { db, type User } from "@/db";
import { notify, notifyManagers, notifyOnce } from "./notify";
import { audit } from "./audit";
import { brandFor } from "./brand";
import { emailHtml, queueEmail, sendQueuedEmails } from "./mail";
import { fmtDate, kampalaToday, ugx, ymd, dateOnly } from "./format";
import { provider, verifyCharge } from "./momo";
import { PdfWriter, embedLogo } from "./pdf";
import { SITE } from "./seo";
import { addDays, ARRIVAL_DAYS, DAYS_AHEAD, guestRefund, MAX_NIGHTS, nightsBetween, policyOf, priceLines, quote, REVIEW_DAYS, type Special } from "./stay-price";
import { layoutKey } from "./unit-kind";

export { nightsBetween, quote };

/** A booking holds its dates for this long while the guest approves the Mobile Money prompt. */
export const HOLD_MINUTES = 30;
const LIVE = ["confirmed", "blocked"] as const;

/** Special-date prices still ahead for each of these units, soonest first: one query, however many units. */
export async function specialsOf(unitIds: number[], tx: Prisma.TransactionClient | typeof db = db) {
  const out = new Map<number, (Special & { id: number })[]>(unitIds.map((i) => [i, []]));
  if (!unitIds.length) return out;
  const rows = await tx.stayRate.findMany({ where: { unitId: { in: unitIds }, to: { gte: dateOnly(kampalaToday()) } }, orderBy: { from: "asc" } });
  for (const r of rows) out.get(r.unitId)?.push({ id: r.id, from: ymd(r.from), to: ymd(r.to), price: r.price, label: r.label });
  return out;
}

type Kind = { id: number } & Parameters<typeof layoutKey>[0];
/** Stars for each of these places. Places laid out the same in one building share them, as they share photos. */
export async function ratingsOf(units: Kind[]) {
  const out = new Map<number, { rating: number | null; reviews: number }>();
  if (!units.length) return out;
  const rows = await db.booking.findMany({ where: { rating: { not: null }, unit: { mode: "short", propertyId: { in: [...new Set(units.map((u) => u.propertyId))] } } },
    select: { rating: true, unit: { select: { propertyId: true, mode: true, bedrooms: true, bathrooms: true, selfContained: true, furnished: true } } } });
  const by = new Map<string, number[]>();
  for (const r of rows) { const k = layoutKey(r.unit); by.set(k, [...(by.get(k) ?? []), r.rating!]); }
  for (const u of units) { const all = by.get(layoutKey(u)) ?? []; out.set(u.id, { rating: all.length ? all.reduce((a, b) => a + b, 0) / all.length : null, reviews: all.length }); }
  return out;
}

/** Bookings that brought money in: stays paid for, and the part kept when one was cancelled. Pair with `keptOf`. */
export const PAID_STAYS = { status: { in: ["confirmed", "completed", "cancelled"] }, paidAt: { not: null } } satisfies Prisma.BookingWhereInput;
export const keptOf = (b: { total: number; refundDue: number }) => b.total - b.refundDue;
/** Refunds still owed to guests. */
export const REFUND_OWED = { refundDue: { gt: 0 }, refundPaidAt: null } satisfies Prisma.BookingWhereInput;
/** Refunds nobody has dealt with yet: owed, and not already waiting for a super admin to approve. */
export async function refundsToPay() {
  const asked = await db.approvalRequest.findMany({ where: { entity: "booking", kind: "refund", status: "pending" }, select: { entityId: true } });
  return db.booking.count({ where: { ...REFUND_OWED, id: { notIn: asked.map((a) => a.entityId) } } });
}
/** The owner's own page for their bookings; landlords and agents see different ones. */
async function tellOwner(landlordId: number, msg: string) {
  const role = (await db.user.findUnique({ where: { id: landlordId }, select: { role: true } }))?.role;
  await notify(landlordId, msg, role === "agent" ? "/agent/bookings" : "/landlord");
}

/** Bookings that occupy nights: confirmed, host-blocked, or pending and still inside their payment hold. */
const occupying = (): Prisma.BookingWhereInput => ({
  OR: [{ status: { in: [...LIVE] } }, { status: "pending", createdAt: { gt: new Date(Date.now() - HOLD_MINUTES * 60000) } }],
});

export async function bookedNights(unitId: number, from: string, to: string) {
  return (await bookedNightsOf([unitId], from, to)).get(unitId)!;
}

/** The nights taken in each of these units: one query, however many units. */
export async function bookedNightsOf(unitIds: number[], from: string, to: string) {
  const rows = await db.booking.findMany({
    where: { unitId: { in: unitIds }, checkIn: { lt: dateOnly(to) }, checkOut: { gt: dateOnly(from) }, ...occupying() },
    select: { unitId: true, checkIn: true, checkOut: true },
  });
  const nights = new Map(unitIds.map((i) => [i, new Set<string>()]));
  for (const r of rows) for (let d = ymd(r.checkIn); d < ymd(r.checkOut); d = addDays(d, 1)) nights.get(r.unitId)!.add(d);
  return nights;
}

/** Of these units, the ones with a booking or block overlapping the dates: one query, however many units. */
export async function takenUnits(unitIds: number[], checkIn: string, checkOut: string) {
  if (!unitIds.length) return new Set<number>();
  const rows = await db.booking.findMany({
    where: { unitId: { in: unitIds }, checkIn: { lt: dateOnly(checkOut) }, checkOut: { gt: dateOnly(checkIn) }, ...occupying() },
    select: { unitId: true }, distinct: ["unitId"],
  });
  return new Set(rows.map((r) => r.unitId));
}

export async function isFree(unitId: number, checkIn: string, checkOut: string, tx: Prisma.TransactionClient | typeof db = db) {
  return (await tx.booking.count({ where: { unitId, checkIn: { lt: dateOnly(checkOut) }, checkOut: { gt: dateOnly(checkIn) }, ...occupying() } })) === 0;
}

export type StayError = { error: string };

/** Validates dates and guests against the unit's rules. */
export function checkStay(u: { minNights: number; maxGuests: number }, checkIn: string, checkOut: string, guests: number): string | null {
  const today = kampalaToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) return "Choose your check-in and check-out dates";
  if (checkIn < today) return "Check-in can't be in the past";
  const n = nightsBetween(checkIn, checkOut);
  if (n < 1) return "Check-out must be after check-in";
  if (n < u.minNights) return `This home needs at least ${u.minNights} night${u.minNights > 1 ? "s" : ""}`;
  if (n > MAX_NIGHTS) return "Stays are limited to 90 nights — for longer, rent it monthly";
  if (checkIn > addDays(today, DAYS_AHEAD)) return "Bookings open up to a year ahead";
  if (guests < 1 || guests > u.maxGuests) return `Up to ${u.maxGuests} guest${u.maxGuests > 1 ? "s" : ""}`;
  return null;
}

/**
 * Creates a pending booking that holds the nights while the guest pays. The unit row is locked and the dates
 * re-checked inside the transaction; the database's exclusion constraint is the final guard.
 */
export async function holdBooking(guest: User, unitId: number, checkIn: string, checkOut: string, guests: number, method: "mtn" | "airtel", phone: string, seen?: number) {
  const reference = `BK${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString("hex").toUpperCase()}`;
  try {
    return await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM units WHERE id = ${unitId} FOR UPDATE`;
      // Holds whose payment window has passed free their nights now (a late payment is still honoured if the nights are free).
      await tx.booking.updateMany({ where: { unitId, status: "pending", createdAt: { lt: new Date(Date.now() - HOLD_MINUTES * 60000) } }, data: { status: "expired", note: "Payment window ended" } });
      const u = await tx.unit.findUniqueOrThrow({ where: { id: unitId }, include: { property: { select: { landlordId: true } } } });
      if (u.mode !== "short" || !u.listed || !u.nightlyRate) return { error: "This home isn't taking bookings right now" } as StayError;
      if (u.property.landlordId === guest.id) return { error: "You can't book your own home — block the dates instead" } as StayError;
      const bad = checkStay(u, checkIn, checkOut, guests);
      if (bad) return { error: bad } as StayError;
      if (!(await isFree(unitId, checkIn, checkOut, tx))) return { error: "Some of those nights were just booked — pick other dates" } as StayError;
      const q = quote({ ...u, specials: (await specialsOf([unitId], tx)).get(unitId) }, checkIn, checkOut);
      if (seen && seen !== q.total) return { error: `The price for these nights is now ${ugx(q.total)}. Reload the page to see it, then book` } as StayError;
      return tx.booking.create({
        data: { unitId, guestId: guest.id, checkIn: dateOnly(checkIn), checkOut: dateOnly(checkOut), nights: q.nights, guests, nightly: q.prices[0], nightPrices: q.prices, nightsTotal: q.nightsTotal, discount: q.discount, cancelPolicy: u.cancelPolicy, cleaningFee: q.cleaningFee, total: q.total, reference, method, phone, status: "pending" },
      });
    });
  } catch (e) {
    if (String(e).includes("bookings_no_overlap")) return { error: "Some of those nights were just booked — pick other dates" } as StayError;
    throw e;
  }
}

/** Payment confirmed: the hold becomes a confirmed booking with a receipt. Safe to call twice. */
export async function confirmBooking(bookingId: number) {
  const b0 = await db.booking.findUnique({ where: { id: bookingId } });
  if (!b0 || !["pending", "expired", "cancelled"].includes(b0.status) || b0.paidAt) return;
  const receiptNo = `CV-BK-${kampalaToday().slice(0, 4)}-${String(bookingId).padStart(6, "0")}`;
  let claimed;
  try {
    if (b0.status === "cancelled") throw new Error("bookings_no_overlap"); // cancelled while the payment was going through
    if (b0.status === "expired" && !(await isFree(b0.unitId, ymd(b0.checkIn), ymd(b0.checkOut)))) throw new Error("bookings_no_overlap");
    claimed = await db.booking.updateMany({ where: { id: bookingId, status: b0.status, paidAt: null }, data: { status: "confirmed", paidAt: new Date(), receiptNo } });
  } catch (e) {
    // Paid after the hold ran out and someone else has those nights: record it and get CasaVilla to refund.
    if (!String(e).includes("bookings_no_overlap")) throw e;
    const late = b0.status === "cancelled" ? "after it was cancelled" : "after the hold ended and the nights were taken";
    const kept = await db.booking.updateMany({ where: { id: bookingId, paidAt: null }, data: { status: "cancelled", cancelledAt: b0.cancelledAt ?? new Date(), paidAt: new Date(), refundDue: b0.total, note: `Paid ${late}` } });
    if (!kept.count) return;
    await notifyManagers(`Booking ${b0.reference} was paid ${late}. Refund ${ugx(b0.total)} to the guest.`, "/manager/stays#refunds", undefined, { important: true });
    await notify(b0.guestId, `Your payment for booking ${b0.reference} arrived ${late}. CasaVilla will refund ${ugx(b0.total)}.`, `/stays/bookings/${b0.id}`);
    return;
  }
  if (!claimed.count) return;
  const b = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { guest: true, unit: { include: { property: true } } } });
  const where = `${b.unit.property.name} · ${b.unit.label}`;
  await notify(b.guestId, `Booking confirmed! ${where}, ${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)} (${b.nights} night${b.nights > 1 ? "s" : ""}). Receipt ${receiptNo}.`, `/stays/bookings/${b.id}`);
  await tellOwner(b.unit.property.landlordId, `New booking at ${where}, ${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)} — ${ugx(b.total)} paid.`);
  await audit(b.guestId, "booking.confirmed", "booking", b.id, `${where} ${ymd(b.checkIn)}→${ymd(b.checkOut)} ${ugx(b.total)}`);
  if (b.guest.emailReceipts) {
    const brand = await brandFor(b.unit.property.landlordId);
    await queueEmail({
      to: b.guest.email, subject: `Booking confirmed — ${b.unit.property.name}, ${fmtDate(b.checkIn)}`, attachKind: "booking", attachId: b.id,
      html: emailHtml({ accent: brand.accentColor, title: "Your stay is booked", lines: [`${where}`, `Check-in ${fmtDate(b.checkIn)} from ${b.unit.checkInFrom} · check-out ${fmtDate(b.checkOut)} by ${b.unit.checkOutBy}.`, `${b.nights} night${b.nights > 1 ? "s" : ""}, ${b.guests} guest${b.guests > 1 ? "s" : ""} — ${ugx(b.total)} paid. Receipt ${receiptNo} attached.`], button: { label: "View booking", href: `${SITE}/stays/bookings/${b.id}` }, footer: brand.displayName }),
    });
    await sendQueuedEmails(3).catch(() => 0);
  }
}

export async function failBooking(bookingId: number) {
  await db.booking.updateMany({ where: { id: bookingId, status: "pending" }, data: { status: "expired", note: "Payment not completed" } });
}

/**
 * Cancelling. Unpaid holds just end. A guest gets back what the home's rule gave them when they booked; when
 * CasaVilla cancels, everything. The refund stays on the office's list until it is marked paid (it is sent by hand).
 */
export async function cancelBooking(bookingId: number, actor: User, reason: string | null) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { unit: { include: { property: true } }, guest: true } });
  if (!b) return { error: "Booking not found" };
  const isGuest = b.guestId === actor.id, isHost = actor.role === "manager"; // CasaVilla runs stays for owners
  if (!isGuest && !isHost) return { error: "Not allowed" };
  if (!["pending", "confirmed", "blocked"].includes(b.status)) return { error: `This booking is already ${b.status}` };
  const today = kampalaToday();
  if (b.status === "confirmed" && ymd(b.checkIn) <= today && !isHost) return { error: "The stay has started — contact CasaVilla" };
  const refund = b.status !== "confirmed" ? 0 : isGuest ? guestRefund({ ...b, checkIn: ymd(b.checkIn) }, today) : b.total;
  const done = await db.booking.updateMany({ where: { id: b.id, status: b.status }, data: { status: "cancelled", cancelledAt: new Date(), refundDue: refund, note: reason } });
  if (!done.count) return { error: "This booking just changed — refresh" };
  const where = `${b.unit.property.name} · ${b.unit.label}`;
  if (b.status !== "blocked") {
    const what = `Booking for ${where} (${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)}) was cancelled by ${isGuest ? "the guest" : "CasaVilla"}.`;
    if (isGuest) await notifyManagers(`${what}${refund ? ` Refund ${ugx(refund)} to ${b.guest.name}.` : ""}`, refund ? "/manager/stays#refunds" : "/manager/stays", undefined, { important: refund > 0 });
    else await notify(b.guestId, `${what}${refund ? ` CasaVilla will refund ${ugx(refund)}.` : ""}`, `/stays/bookings/${b.id}`);
    if (b.status === "confirmed") await tellOwner(b.unit.property.landlordId, what);
  }
  await audit(actor.id, "booking.cancelled", "booking", b.id, [reason, refund ? `${ugx(refund)} to refund` : null].filter(Boolean).join(" · "));
  return { ok: true, refund };
}

/** Host keeps nights for themselves or maintenance. */
export async function blockDates(host: User, unitId: number, from: string, to: string, note: string | null) {
  const u = await db.unit.findUnique({ where: { id: unitId }, include: { property: true } });
  if (!u || (host.role !== "manager" && u.property.landlordId !== host.id)) return { error: "Unit not found" };
  if (u.mode !== "short") return { error: "Only short-stay units have a booking calendar" };
  if (nightsBetween(from, to) < 1) return { error: "Choose at least one night" };
  try {
    return await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM units WHERE id = ${unitId} FOR UPDATE`;
      if (!(await isFree(unitId, from, to, tx))) return { error: "Some of those nights are already booked" };
      const n = nightsBetween(from, to);
      return tx.booking.create({
        data: { unitId, guestId: host.id, checkIn: dateOnly(from), checkOut: dateOnly(to), nights: n, nightly: 0, cleaningFee: 0, total: 0, status: "blocked", reference: `BLK${Date.now().toString(36).toUpperCase()}${randomBytes(2).toString("hex")}`, note },
      });
    });
  } catch (e) {
    if (String(e).includes("bookings_no_overlap")) return { error: "Some of those nights are already booked" };
    throw e;
  }
}

/** Housekeeping: close unpaid holds, finish past stays, remind guests the day before. */
export async function expireStaleBookings() {
  const cutoff = new Date(Date.now() - HOLD_MINUTES * 60000);
  const stale = await db.booking.findMany({ where: { status: "pending", createdAt: { lt: cutoff } }, take: 50 });
  for (const b of stale) {
    const r = provider === "sandbox" ? "failed" : await verifyCharge(b.reference, b.total);
    if (r === "success") await confirmBooking(b.id); else await failBooking(b.id);
  }
  // Cancelled while the payment was going through: if the money still arrived, it must be given back.
  if (provider !== "sandbox") {
    const paying = await db.booking.findMany({ where: { status: "cancelled", paidAt: null, total: { gt: 0 }, cancelledAt: { gt: new Date(Date.now() - 86400000) } }, take: 20 });
    for (const b of paying) if ((await verifyCharge(b.reference, b.total)) === "success") await confirmBooking(b.id);
  }
  const today = kampalaToday();
  await db.booking.updateMany({ where: { status: "confirmed", checkOut: { lte: dateOnly(today) } }, data: { status: "completed" } });
  const tomorrow = await db.booking.findMany({ where: { status: "confirmed", checkIn: dateOnly(addDays(today, 1)) }, include: { unit: { include: { property: true } } } });
  for (const b of tomorrow) {
    await notifyOnce(`stay-tomorrow:${b.id}`, b.guestId, `Your stay at ${b.unit.property.name} starts tomorrow — check-in from ${b.unit.checkInFrom}. ${b.unit.property.landmark ? `Landmark: ${b.unit.property.landmark}.` : ""}`, `/stays/bookings/${b.id}`);
    await notifyManagers(`Guest arriving tomorrow at ${b.unit.property.name} · ${b.unit.label}. Prepare the unit.`, "/manager/stays", `stay-tomorrow-office:${b.id}`);
  }
  // The day after they leave, and for a couple of days more in case that run was missed.
  const left = await db.booking.findMany({ where: { status: "completed", rating: null, checkOut: { gte: dateOnly(addDays(today, -3)), lt: dateOnly(today) } }, include: { unit: { include: { property: { select: { name: true } } } } } });
  for (const b of left) await notifyOnce(`stay-review:${b.id}`, b.guestId, `How was your stay at ${b.unit.property.name}? Your stars help other guests choose.`, `/stays/bookings/${b.id}#review`);
  return stale.length;
}

/** A guest can review once they have left, for two weeks, once. */
export const canReview = (b: { status: string; rating: number | null; checkOut: Date }, today = kampalaToday()) =>
  ["confirmed", "completed"].includes(b.status) && !b.rating && ymd(b.checkOut) <= today && nightsBetween(ymd(b.checkOut), today) <= REVIEW_DAYS;

export async function reviewStay(guest: User, bookingId: number, rating: number, review: string | null) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { unit: { include: { property: { select: { name: true } } } } } });
  if (!b || b.guestId !== guest.id) return { error: "Booking not found" };
  if (b.rating) return { error: "You've already reviewed this stay" };
  if (!canReview(b)) return { error: ymd(b.checkOut) > kampalaToday() ? "You can review the stay after you leave" : "Reviews close two weeks after a stay" };
  const done = await db.booking.updateMany({ where: { id: b.id, rating: null }, data: { rating, review, reviewedAt: new Date() } });
  if (!done.count) return { error: "You've already reviewed this stay" };
  await notifyManagers(`${rating}★ from a guest at ${b.unit.property.name} · ${b.unit.label}${review ? `: "${review}"` : ""}`, "/manager/stays#reviews");
  await audit(guest.id, "booking.reviewed", "booking", b.id, `${rating}★`);
  return { ok: true };
}

/** Entry and Wi-Fi details: only for the booked guest, from two days before check-in until they leave. */
export async function arrivalFor(b: { status: string; unitId: number; checkIn: Date; checkOut: Date }) {
  const today = kampalaToday();
  if (b.status !== "confirmed" || today < addDays(ymd(b.checkIn), -ARRIVAL_DAYS) || today > ymd(b.checkOut)) return null;
  return (await db.stayArrival.findUnique({ where: { unitId: b.unitId } }))?.arrivalInfo ?? null;
}

/** A price for special dates, on one place or on all those laid out like it in the building. */
export async function setSpecial(unitId: number, s: Special, all: boolean) {
  const u = await db.unit.findUnique({ where: { id: unitId } });
  if (!u || u.mode !== "short") return { error: "Only short-stay places have nightly prices" };
  if (s.to < s.from) return { error: "The last night can't be before the first" };
  if (s.to < kampalaToday()) return { error: "Those nights have already passed" };
  const kind = all ? (await db.unit.findMany({ where: { propertyId: u.propertyId, mode: "short" } })).filter((x) => layoutKey(x) === layoutKey(u)).map((x) => x.id) : [u.id];
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM units WHERE id = ANY(${kind}) ORDER BY id FOR UPDATE`;
    const clash = await tx.stayRate.findFirst({ where: { unitId: { in: kind }, from: { lte: dateOnly(s.to) }, to: { gte: dateOnly(s.from) } }, include: { unit: { select: { label: true } } } });
    if (clash) return { error: `${clash.unit.label} already has a special price from ${fmtDate(clash.from)} to ${fmtDate(clash.to)}. Remove it first` };
    await tx.stayRate.createMany({ data: kind.map((id) => ({ unitId: id, from: dateOnly(s.from), to: dateOnly(s.to), price: s.price, label: s.label ?? null })) });
    return { ok: true, places: kind.length };
  });
}

export async function bookingData(id: number, viewer?: User) {
  const b = await db.booking.findUnique({ where: { id }, include: { guest: true, unit: { include: { property: { include: { landlord: true } } } } } });
  if (!b) return null;
  if (viewer && viewer.role !== "manager" && viewer.id !== b.guestId && viewer.id !== b.unit.property.landlordId) return null;
  return { b, brand: await brandFor(b.unit.property.landlordId) };
}

export async function bookingPdf(d: NonNullable<Awaited<ReturnType<typeof bookingData>>>) {
  const { b, brand } = d;
  const p = b.unit.property;
  const w = await PdfWriter.create({ accent: brand.accentColor, title: `Booking ${b.reference}`, author: brand.displayName, footer: brand.showCasaVilla ? "Generated by CasaVilla Property Management" : brand.displayName });
  const top = w.y;
  const logo = await embedLogo(w, brand.logoFileId);
  if (logo) w.image(logo, 150, 60);
  w.y = top;
  w.text(brand.displayName, { x: w.W / 2, size: 11, bold: true, align: "right" });
  for (const l of [brand.address, brand.phone, brand.email, brand.tin && `TIN: ${brand.tin}`].filter(Boolean) as string[]) w.text(l, { x: w.W / 2, size: 8.5, align: "right" });
  w.y = Math.min(w.y, top - 70); w.rule(w.accent);
  w.text(b.status === "confirmed" || b.status === "completed" ? "BOOKING CONFIRMATION & RECEIPT" : `BOOKING — ${b.status.toUpperCase()}`, { size: 9, bold: true, color: w.accent });
  w.text(b.receiptNo ?? b.reference, { size: 20, bold: true });
  w.gap(4);
  w.facts([
    ["Guest", `${b.guest.name} · ${b.guest.phone}`], ["Booked on", fmtDate(b.createdAt)],
    ["Property", `${p.name} · ${b.unit.label}`], ["Address", p.location],
    ["Check-in", `${fmtDate(b.checkIn)} from ${b.unit.checkInFrom}`], ["Check-out", `${fmtDate(b.checkOut)} by ${b.unit.checkOutBy}`],
    ["Guests", String(b.guests)], ["Payment", b.paidAt ? `${b.method === "airtel" ? "Airtel Money" : "MTN Mobile Money"} · ${fmtDate(b.paidAt)}` : "Not paid"],
  ]);
  w.gap(6);
  w.table(["Description", "", "Amount"], [
    ...priceLines(b.nightPrices.length ? b.nightPrices : Array(b.nights).fill(b.nightly) as number[]).map((l) => [`${l.n} night${l.n > 1 ? "s" : ""} × ${ugx(l.price)}`, "", ugx(l.n * l.price)]),
    ...(b.discount ? [["Longer-stay discount", "", `-${ugx(b.discount)}`]] : []),
    ...(b.cleaningFee ? [["Cleaning fee", "", ugx(b.cleaningFee)]] : []),
  ], { widths: [300, 80, 119.28], totalRows: [["Total", "", ugx(b.total)]] });
  w.gap(10);
  if (p.landmark && ["confirmed", "completed"].includes(b.status)) w.text(`Directions: ${p.landmark}`, { size: 9 });
  if (b.unit.houseRules) { w.heading("House rules", 10); w.text(b.unit.houseRules, { size: 9 }); }
  w.heading("Cancellation", 10);
  w.text(`${policyOf(b.cancelPolicy).text} Refunds are sent to the Mobile Money number used to pay.`, { size: 9 });
  if (b.refundDue) w.text(b.refundPaidAt ? `Refunded: ${ugx(b.refundDue)} on ${fmtDate(b.refundPaidAt)}.` : `Refund to be paid: ${ugx(b.refundDue)}.`, { size: 9, bold: true });
  if (b.note) w.text(`Note: ${b.note}`, { size: 9, italic: true });
  w.signature([{ label: brand.signatoryTitle || `For ${brand.displayName}`, name: brand.signatory ?? undefined }]);
  return w.bytes();
}
