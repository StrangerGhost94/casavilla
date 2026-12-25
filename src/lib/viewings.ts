import "server-only";
import type { User } from "@prisma/client";
import { db } from "@/db";
import { audit } from "@/lib/audit";
import { notifyManagers } from "@/lib/notify";
import { fmtDateTime } from "@/lib/format";

/** "2026-11-02" + "10:00" in Kampala time. */
const kampala = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);

export function viewingTime(fd: FormData) {
  const date = String(fd.get("date") ?? ""), time = String(fd.get("time") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const at = kampala(date, time);
  if (Number.isNaN(at.getTime())) return null;
  return at;
}

export function checkViewingTime(at: Date | null) {
  if (!at) return "Choose a day and a time";
  if (at.getTime() < Date.now() + 60 * 60_000) return "Choose a time at least an hour from now";
  if (at.getTime() > Date.now() + 90 * 86_400_000) return "Choose a day within the next three months";
  const h = Number(at.toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Kampala" }));
  if (h < 8 || h > 18) return "Viewings are between 8am and 6pm";
  return null;
}

/**
 * A tenant or buyer asks to see a home at a chosen time. Used by the listing page's form and by requests made
 * offline and sent later from the phone's outbox. Returns the new viewing's id, or the reason it can't be booked.
 */
export async function bookViewing(u: User, fd: FormData): Promise<{ id: number } | { error: string }> {
  const unitId = Number(fd.get("unitId")) || null, saleListingId = Number(fd.get("saleListingId")) || null;
  const at = viewingTime(fd);
  const bad = checkViewingTime(at);
  if (bad) return { error: bad };
  let hostId: number, what: string;
  if (unitId) {
    const unit = await db.unit.findUnique({ where: { id: unitId }, select: { label: true, status: true, listed: true, property: { select: { name: true, landlordId: true, archivedAt: true, landlord: { select: { status: true } } } } } });
    if (!unit || !unit.listed || unit.status !== "vacant" || unit.property.archivedAt || unit.property.landlord.status !== "active") return { error: "This home isn't available to view" };
    hostId = unit.property.landlordId; what = `${unit.property.name} · ${unit.label}`;
  } else if (saleListingId) {
    const l = await db.saleListing.findUnique({ where: { id: saleListingId }, select: { title: true, status: true, ownerId: true, owner: { select: { status: true } } } });
    if (!l || !["active", "under_offer"].includes(l.status) || l.owner.status !== "active") return { error: "This listing isn't available to view" };
    hostId = l.ownerId; what = l.title;
  } else return { error: "Choose a home to view" };
  if (hostId === u.id) return { error: "This is your own listing" };
  const open = await db.viewing.findFirst({ where: { requesterId: u.id, unitId, saleListingId, status: { in: ["requested", "proposed", "confirmed"] }, at: { gt: new Date() } } });
  if (open) return { error: "You already have a viewing booked for this home — see Viewings" };
  const note = String(fd.get("note") ?? "").trim().slice(0, 500) || null;
  const v = await db.viewing.create({ data: { unitId, saleListingId, requesterId: u.id, hostId, at: at!, note } });
  await audit(u.id, "viewing.requested", "viewing", v.id, `${what}, ${fmtDateTime(at)}`);
  await notifyManagers(`${u.name} would like to view ${what} on ${fmtDateTime(at)}. Confirm or suggest another time.`, "/viewings");
  return { id: v.id };
}
