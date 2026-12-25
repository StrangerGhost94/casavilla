"use server";
import { closeDeadRequests, tellGone, waitingOn } from "@/lib/closing";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, type User } from "@/db";
import { readVideoUrl } from "@/lib/video-form";
import { getUser, requireUser } from "@/lib/auth";
import { fail } from "@/lib/flash";
import { audit } from "@/lib/audit";
import { requireChecklist } from "@/lib/checklist";
import { notify, notifyManagers } from "@/lib/notify";
import { saveUpload } from "@/lib/uploads";
import { normalizePhone, kampalaToday, isUgPhone } from "@/lib/format";
import { placeLine, readPlace } from "@/lib/geo-form";
import { id, num, oneOf, reqText, text } from "@/lib/validate";
import { usdRate } from "@/lib/fx";
import { twins } from "@/lib/sale-twins";
import { AGENT_LISTING_DAYS, agentNeeds, askFull, fullUgx, fullUsd, REPORT_REASONS, SALE_FEATURES, SALE_KINDS, SIZE_UNITS, TENURES, TITLE_STATUSES } from "@/lib/sales";

const refresh = () => revalidatePath("/", "layout");
const base = (u: User) => `/${u.role}/sale`;

async function ownedListing(u: User, listingId: number) {
  const l = await db.saleListing.findUnique({ where: { id: listingId } });
  if (!l || (u.role !== "manager" && l.ownerId !== u.id)) return fail("Listing not found");
  return l;
}


const inDays = (n: number) => new Date(Date.now() + n * 86400000);

/** A price typed in shillings or US dollars → its shilling value, and the dollars when dollars were chosen. */
async function readPrice(fd: FormData, key: string, label: string) {
  const v = num(fd, key), usd = fd.get("currency") === "USD";
  const ugx = v && usd ? v * (await usdRate()).ugx : v;
  if (!v || !ugx || !Number.isFinite(ugx) || ugx < 100_000 || ugx > 1e13) return fail(`Enter ${label} in ${usd ? "US dollars" : "UGX"}`);
  return { ugx: Math.round(ugx), usd: usd ? Math.round(v) : null };
}

/**
 * Create or edit a listing. The office's goes live at once. An approved agent publishes their own (publishAgentSale) once
 * the photos and the owner's authority are in; the office is told and can take it down.
 */
export async function saveSaleListing(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const existing = id(fd) ? await ownedListing(u, id(fd)) : null;
  const kind = await oneOf(fd, "kind", SALE_KINDS, "what you're selling");
  const title = await reqText(fd, "title", "a headline", { max: 100 });
  const description = await text(fd, "description", "the description", { optional: true, max: 5000 });
  const videoUrl = await readVideoUrl(fd);
  const price = await readPrice(fd, "price", "the asking price");
  const sizeValue = num(fd, "sizeValue");
  if (sizeValue != null && (!Number.isFinite(sizeValue) || sizeValue <= 0 || sizeValue > 1e7)) return fail("Check the size");
  const sizeUnit = sizeValue != null ? await oneOf(fd, "sizeUnit", SIZE_UNITS, "the size unit") : null;
  const plotDims = await text(fd, "plotDims", "the plot measurements", { optional: true, max: 40 });
  if ((kind === "land" || kind === "farm") && !sizeValue && !plotDims) return fail("Give the land size (e.g. 50 decimals) or the plot measurements (e.g. 50 × 100 ft)");
  const isBuilding = kind === "house" || kind === "apartment" || kind === "commercial";
  const bedrooms = isBuilding ? num(fd, "bedrooms") : null;
  const bathrooms = isBuilding ? num(fd, "bathrooms") : null;
  for (const [v, l] of [[bedrooms, "bedrooms"], [bathrooms, "bathrooms"]] as const) if (v != null && (!Number.isInteger(v) || v < 0 || v > 50)) return fail(`Check the number of ${l}`);
  const tenure = String(fd.get("tenure") || "") ? await oneOf(fd, "tenure", TENURES, "the tenure") : null;
  const titleStatus = await oneOf(fd, "titleStatus", TITLE_STATUSES, "the title status", "titled");
  const features = fd.getAll("features").map(String).filter((f) => (SALE_FEATURES as readonly string[]).includes(f));
  const place = await readPlace(fd, { required: true });
  const location = await placeLine(place);
  const { building: _building, ...spot } = place; // sale listings keep estate/street/plot/landmark, not a building name
  void _building;
  const data = {
    kind, title, description: description || null, videoUrl, price: price.ugx, usdPrice: price.usd, negotiable: fd.get("negotiable") === "on",
    sizeValue, sizeUnit, plotDims: plotDims || null, bedrooms, bathrooms, tenure, titleStatus, features, location, ...spot,
  };
  if (existing) {
    // "Title verified" is about one piece of land: when its title, kind, size or place changes, CasaVilla checks it again.
    const same = (["titleStatus", "tenure", "kind", "sizeValue", "sizeUnit", "plotDims", "locationId", "plot"] as const).every((k) => (existing[k] ?? null) === ((data as Record<string, unknown>)[k] ?? null));
    const reverify = existing.titleVerified && !same && (u.role === "agent" || existing.titleStatus !== titleStatus);
    // One the office sent back goes to the office again.
    const recheck = existing.status === "rejected";
    await db.saleListing.update({ where: { id: existing.id }, data: { ...data, ...(reverify ? { titleVerified: false } : {}), ...(recheck ? { status: "pending", reviewNote: null } : {}) } });
    if (recheck) await notifyManagers(`Sale listing updated for review: ${title}`, `/manager/sale/${existing.id}`);
    else if (u.role === "agent" && ["active", "under_offer"].includes(existing.status)) await notifyManagers(`Agent ${u.name} changed a live listing: ${title}${reverify ? ". The “Title verified” badge came off; check the title again" : ""}`, `/manager/sale/${existing.id}`);
    await audit(u.id, "sale.updated", "sale", existing.id, title);
    refresh();
    redirect(`${base(u)}/${existing.id}`);
  }
  const auto = u.role === "manager";
  const l = await db.saleListing.create({ data: { ...data, ownerId: u.id, status: auto ? "active" : "pending", publishedAt: auto ? new Date() : null } });
  await audit(u.id, "sale.created", "sale", l.id, `${title} — ${location}`);
  refresh();
  redirect(`${base(u)}/${l.id}?new=1`);
}

/** An approved agent puts their own listing live. No review first, but every safeguard is checked here again. */
export async function publishAgentSale(fd: FormData) {
  const u = await requireUser("agent");
  const l = await ownedListing(u, id(fd));
  if (fd.get("confirm") !== "on") return fail("Tick the box to confirm the listing is true");
  await publishFor(u, l.id);
  refresh();
}

async function publishFor(u: User, listingId: number) {
  const l = await db.saleListing.findUniqueOrThrow({ where: { id: listingId }, include: { _count: { select: { photos: true } } } });
  if (l.status !== "pending") return fail("This listing can't be published right now");
  const needs = agentNeeds({ held: l.held, mandateFileId: l.mandateFileId, photos: l._count.photos, ownerStatus: u.status });
  if (needs.length) return fail(`Before it can go live it needs: ${needs.join("; ").toLowerCase().replace(/casavilla/g, "CasaVilla")}`);
  const done = await db.saleListing.updateMany({ where: { id: l.id, status: "pending", held: false, mandateFileId: { not: null } }, data: { reviewNote: null, status: "active", publishedAt: l.publishedAt ?? new Date(), expiresAt: inDays(AGENT_LISTING_DAYS), soldAt: null } });
  if (!done.count) return fail("This listing just changed. Please look at it again");
  await audit(u.id, "sale.published", "sale", l.id, `${l.title}: published by the agent, who confirmed the owner agreed and the details are true`);
  const twin = await db.saleListing.count({ where: twins(l) });
  await notifyManagers(`Agent ${u.name} published: ${l.title} (${l.location}), ${askFull(l)}.${twin ? " It may be a duplicate of another listing; please check it." : ""}`, `/manager/sale/${l.id}`, undefined, { important: twin > 0 });
}

/** Owner: mark under offer / sold / withdrawn, or put back on the market. */
export async function setSaleStatus(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const l = await ownedListing(u, id(fd));
  const to = await oneOf(fd, "status", ["active", "under_offer", "sold", "withdrawn"] as const, "status");
  const allowed: Record<string, string[]> = {
    active: ["under_offer", "sold", "withdrawn"], under_offer: ["active", "sold", "withdrawn"], withdrawn: ["active"], sold: ["active"], pending: ["withdrawn"], rejected: ["withdrawn"], expired: ["active", "withdrawn"],
  };
  if (!allowed[l.status]?.includes(to)) return fail("That change isn't possible right now");
  // A sale by an agent is recorded by the office with the price, so CasaVilla's commission is right.
  if (to === "sold" && (u.role === "agent" || (await isAgentListing(l.ownerId)))) return fail(u.role === "agent" ? "Tell the CasaVilla office it sold; they record the price" : "Use “Record the sale” and enter the price");
  // Back on the market: the agent publishes it again; one that was recorded as sold goes through the office.
  const status = to === "active" && ["withdrawn", "sold", "expired"].includes(l.status) && u.role !== "manager" ? "pending" : to;
  const held = status === "pending" && l.status === "sold" ? true : u.role === "manager" && status === "active" ? false : l.held;
  const renew = u.role === "manager" && status === "active" && l.status !== "under_offer" && (await isAgentListing(l.ownerId)) ? { expiresAt: inDays(AGENT_LISTING_DAYS) } : {};
  await db.saleListing.update({ where: { id: l.id }, data: { status, held, ...renew, soldAt: to === "sold" ? new Date() : status === "active" || status === "pending" ? null : l.soldAt } });
  if (status === "pending" && held) await notifyManagers(`Listing back for review: ${l.title}`, `/manager/sale/${l.id}`);
  await audit(u.id, `sale.${status}`, "sale", l.id, l.title);
  await closeDeadRequests();
  refresh();
}

/** CasaVilla: publish, or send back / take down with a note. An agent's listing that was sent back needs the office to go live again. */
export async function reviewSale(fd: FormData) {
  const u = await requireUser("manager");
  const l = await db.saleListing.findUnique({ where: { id: id(fd) }, include: { photos: { select: { id: true } } } });
  if (!l) return fail("Listing not found");
  const d = fd.get("decision");
  if (d !== "approve" && d !== "reject") return fail("Choose publish or send back");
  const checklist = d === "approve" ? await requireChecklist(fd, "sale") : null;
  if (d === "approve") {
    if (!l.photos.length) return fail("Add at least one photo before publishing");
    const owner = await db.user.findUnique({ where: { id: l.ownerId }, select: { role: true, status: true } });
    const agent = owner?.role === "agent";
    if (agent && owner.status !== "active") return fail("Approve the agent first (People & approvals)");
    if (agent && !l.mandateFileId) return fail("The agent must upload the owner's written authority to sell first");
    await db.saleListing.update({ where: { id: l.id }, data: { status: "active", held: false, reviewNote: null, publishedAt: l.publishedAt ?? new Date(), ...(agent ? { expiresAt: inDays(AGENT_LISTING_DAYS) } : {}) } });
    await notify(l.ownerId, `Your listing "${l.title}" is now live on CasaVilla.`, `/sale/${l.id}`);
  } else {
    if (!["pending", "active", "under_offer"].includes(l.status)) return fail("This listing isn't live or waiting");
    const note = await reqText(fd, "note", "what needs changing", { max: 500 });
    await db.saleListing.update({ where: { id: l.id }, data: { status: "rejected", held: true, reviewNote: note } });
    await notify(l.ownerId, `${l.status === "pending" ? "" : "CasaVilla took your listing down. "}"${l.title}" needs changes: ${note}`, (await isAgentListing(l.ownerId)) ? `/agent/sale/${l.id}` : `/sale/${l.id}`);
  }
  await closeDeadRequests();
  await audit(u.id, `sale.review.${d}`, "sale", l.id, l.title, db, checklist ? { after: { checklist } } : {});
  refresh();
}

export async function verifySaleTitle(fd: FormData) {
  const u = await requireUser("manager");
  const l = await db.saleListing.findUnique({ where: { id: id(fd) } });
  if (!l) return fail("Listing not found");
  const on = fd.get("on") === "1";
  if (on && l.titleStatus !== "titled") return fail("Only listings with a land title can be marked as verified");
  await db.saleListing.update({ where: { id: l.id }, data: { titleVerified: on } });
  await audit(u.id, on ? "sale.title_verified" : "sale.title_unverified", "sale", l.id, l.title);
  refresh();
}

export async function uploadSalePhoto(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const l = await ownedListing(u, id(fd, "listingId"));
  const count = await db.salePhoto.count({ where: { listingId: l.id } });
  if (count >= 20) return { error: "Up to 20 photos per listing" };
  const fileId = await saveUpload(fd.get("photo"), u.id, true, true);
  if (!fileId) return { error: "Choose a photo" };
  const cover = count === 0;
  await db.$transaction([
    db.salePhoto.create({ data: { listingId: l.id, fileId, sort: count, isCover: cover } }),
    ...(cover ? [db.saleListing.update({ where: { id: l.id }, data: { photoId: fileId } })] : []),
  ]);
  revalidatePath(`${base(u)}/${l.id}`);
  return { ok: true, fileId };
}

export async function setSaleCover(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const ph = await db.salePhoto.findUnique({ where: { id: id(fd) } });
  if (!ph) return fail("Photo not found");
  await ownedListing(u, ph.listingId);
  await db.$transaction([
    db.salePhoto.updateMany({ where: { listingId: ph.listingId }, data: { isCover: false } }),
    db.salePhoto.update({ where: { id: ph.id }, data: { isCover: true } }),
    db.saleListing.update({ where: { id: ph.listingId }, data: { photoId: ph.fileId } }),
  ]);
  refresh();
}

export async function deleteSalePhoto(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const ph = await db.salePhoto.findUnique({ where: { id: id(fd) } });
  if (!ph) return fail("Photo not found");
  const l = await ownedListing(u, ph.listingId);
  if (u.role === "agent" && ["active", "under_offer"].includes(l.status) && (await db.salePhoto.count({ where: { listingId: l.id } })) < 2) return fail("A live listing needs a photo. Add another one first");
  await db.salePhoto.delete({ where: { id: ph.id } });
  if (ph.isCover) {
    const next = await db.salePhoto.findFirst({ where: { listingId: ph.listingId }, orderBy: { sort: "asc" } });
    if (next) await db.salePhoto.update({ where: { id: next.id }, data: { isCover: true } });
    await db.saleListing.update({ where: { id: ph.listingId }, data: { photoId: next?.fileId ?? null } });
  }
  refresh();
}

/** Deletes a listing nobody has enquired about; otherwise it can only be withdrawn. */
export async function deleteSaleListing(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const l = await ownedListing(u, id(fd));
  if (u.role === "agent" && l.held) return fail("CasaVilla is checking this listing, so it can't be deleted. You can withdraw it");
  if (await db.saleEnquiry.count({ where: { listingId: l.id } })) return fail("Buyers have enquired about this listing — withdraw it instead, so their messages are kept");
  const waiting = await waitingOn({ saleListingId: l.id });
  await db.saleListing.delete({ where: { id: l.id } });
  await tellGone(waiting, l.title);
  await audit(u.id, "sale.deleted", "sale", l.id, l.title);
  refresh();
  redirect(base(u));
}

async function isAgentListing(ownerId: number) {
  return (await db.user.findUnique({ where: { id: ownerId }, select: { role: true } }))?.role === "agent";
}

/** The owner's written authority to sell (agents). A private file only the agent and the office can open. */
export async function uploadMandate(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const l = await ownedListing(u, id(fd));
  const fileId = await saveUpload(fd.get("mandate"), u.id, false);
  if (!fileId) return fail("Choose the signed letter (PDF or photo)");
  await db.saleListing.update({ where: { id: l.id }, data: { mandateFileId: fileId } });
  await audit(u.id, "sale.mandate_uploaded", "sale", l.id, l.title);
  if (l.held || (u.role === "agent" && l.mandateFileId && ["active", "under_offer"].includes(l.status))) await notifyManagers(`Owner's authority ${l.mandateFileId ? "replaced" : "uploaded"} for "${l.title}". Please check it`, `/manager/sale/${l.id}`);
  refresh();
}

/** Keeps an agent's listing up for another 90 days, or puts an expired one back up if everything is still in place. */
export async function renewSaleListing(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const l = await ownedListing(u, id(fd));
  if (l.status === "expired") {
    await db.saleListing.update({ where: { id: l.id }, data: { status: "pending", expiresAt: null } });
    if (u.role === "agent" && !l.held) await publishFor(u, l.id);
    else await notifyManagers(`Expired listing sent back for review: ${l.title}`, `/manager/sale/${l.id}`);
  } else if (["active", "under_offer"].includes(l.status) && l.expiresAt) {
    if (l.expiresAt.getTime() - Date.now() > 30 * 86400000) return fail("You can renew in the last 30 days before it expires");
    await db.saleListing.update({ where: { id: l.id }, data: { expiresAt: inDays(AGENT_LISTING_DAYS) } });
  } else return fail("This listing doesn't need renewing");
  await audit(u.id, "sale.renewed", "sale", l.id, l.title);
  refresh();
}

/** The office records an agent's sale with the price; CasaVilla's commission is the agent's agreed % of it. */
export async function recordAgentSale(fd: FormData) {
  const u = await requireUser("manager");
  const l = await db.saleListing.findUnique({ where: { id: id(fd) }, include: { owner: { select: { name: true, role: true, salesCommissionPct: true } } } });
  if (!l || l.owner.role !== "agent") return fail("Listing not found");
  if (!["active", "under_offer"].includes(l.status)) return fail("Only a live listing can be marked sold");
  const { ugx: price, usd } = await readPrice(fd, "soldPrice", "the price it sold for");
  const commission = Math.round((price * l.owner.salesCommissionPct) / 100);
  await db.saleListing.update({ where: { id: l.id }, data: { status: "sold", soldAt: new Date(), soldPrice: price, soldUsd: usd, saleCommission: commission } });
  await audit(u.id, "sale.sold", "sale", l.id, `${l.title}: sold for ${usd ? `${fullUsd(usd)} (${fullUgx(price)} at today's rate)` : fullUgx(price)}, CasaVilla commission UGX ${commission.toLocaleString()} (${l.owner.salesCommissionPct}%)`);
  await closeDeadRequests();
  await notify(l.ownerId, `"${l.title}" is recorded as sold. CasaVilla's commission: UGX ${commission.toLocaleString()}.`, `/agent/sale/${l.id}`);
  refresh();
}

/** Anyone can report a listing that looks wrong. The office checks every report. */
export async function reportListing(fd: FormData) {
  const me = await getUser();
  const listingId = id(fd);
  const l = await db.saleListing.findUnique({ where: { id: listingId }, select: { id: true, title: true } });
  if (!l) return fail("Listing not found");
  const reason = await oneOf(fd, "reason", REPORT_REASONS, "what's wrong");
  const details = await text(fd, "details", "the details", { optional: true, max: 1000 });
  const contact = await text(fd, "contact", "your phone or email", { optional: true, max: 120 });
  // Light flood control: a handful per listing per day is plenty.
  if (await db.listingReport.count({ where: { listingId, createdAt: { gt: new Date(Date.now() - 86400000) } } }) >= 10) return fail("Thanks — this listing has already been reported today. CasaVilla is checking it.");
  await db.listingReport.create({ data: { listingId, userId: me?.id ?? null, reason, details: details || null, contact: contact || null } });
  await notifyManagers(`Listing reported (${reason}): ${l.title}`, `/manager/sale/${l.id}`, undefined, { important: true });
  redirect(`/sale/${l.id}?reported=1`);
}

export async function closeListingReport(fd: FormData) {
  const u = await requireUser("manager");
  const r = await db.listingReport.update({ where: { id: id(fd) }, data: { status: "closed" } });
  await audit(u.id, "sale.report_closed", "sale", r.listingId, r.reason);
  refresh();
}

export type EnquiryState = { ok?: boolean; error?: string } | undefined;

/** A buyer's question or viewing request. Works without an account (name + phone), with simple flood limits. */
export async function sendSaleEnquiry(_: EnquiryState, fd: FormData): Promise<EnquiryState> {
  const me = await getUser();
  const l = await db.saleListing.findUnique({ where: { id: id(fd, "listingId") } });
  if (!l || !["active", "under_offer"].includes(l.status)) return { error: "This listing is no longer available." };
  if (me && me.id === l.ownerId) return { error: "This is your own listing." };
  const name = String(fd.get("name") || me?.name || "").trim().slice(0, 80);
  const phone = normalizePhone(String(fd.get("phone") || me?.phone || ""));
  if (name.length < 2) return { error: "Enter your name." };
  if (!isUgPhone(phone) && !/^\+\d{9,15}$/.test(phone)) return { error: "Enter a phone number we can call, e.g. 0772 123 456." };
  const message = String(fd.get("message") || "").trim().slice(0, 1500) || null;
  const wantsViewing = fd.get("wantsViewing") === "on";
  const vd = String(fd.get("viewingDate") || "");
  const viewingDate = wantsViewing && /^\d{4}-\d{2}-\d{2}$/.test(vd) && vd >= kampalaToday() ? new Date(`${vd}T00:00:00Z`) : null;
  if (!message && !wantsViewing) return { error: "Write a question or ask for a viewing." };
  const [recent, today] = await Promise.all([
    db.saleEnquiry.count({ where: { listingId: l.id, phone, createdAt: { gt: new Date(Date.now() - 10 * 60000) } } }),
    db.saleEnquiry.count({ where: { phone, createdAt: { gt: new Date(Date.now() - 86400000) } } }),
  ]);
  if (recent) return { error: "We already have your message — CasaVilla will call you shortly." };
  if (today >= 10) return { error: "You've sent a lot of enquiries today. Please call CasaVilla instead." };
  const e = await db.saleEnquiry.create({ data: { listingId: l.id, userId: me?.id ?? null, name, phone, message, wantsViewing, viewingDate } });
  const what = wantsViewing ? `viewing request${viewingDate ? ` for ${vd}` : ""}` : "question";
  await notifyManagers(`Buyer ${what} from ${name} (${phone}) — ${l.title}`, `/manager/sale/${l.id}`);
  await audit(me?.id ?? null, "sale.enquiry", "sale", l.id, `${name} ${phone}`);
  return { ok: e.id > 0 };
}

export async function markEnquiry(fd: FormData) {
  const u = await requireUser("manager");
  const e = await db.saleEnquiry.findUnique({ where: { id: id(fd) }, include: { listing: true } });
  if (!e || (u.role !== "manager" && e.listing.ownerId !== u.id)) return fail("Enquiry not found");
  const status = await oneOf(fd, "status", ["new", "contacted", "closed"] as const, "status");
  await db.saleEnquiry.update({ where: { id: e.id }, data: { status } });
  refresh();
}

/** Counted once per visit from the listing page (not for the owner or CasaVilla). */
export async function countSaleView(listingId: number) {
  const me = await getUser();
  const l = await db.saleListing.findUnique({ where: { id: listingId }, select: { ownerId: true, status: true } });
  if (!l || me?.id === l.ownerId || me?.role === "manager" || !["active", "under_offer"].includes(l.status)) return;
  await db.saleListing.update({ where: { id: listingId }, data: { views: { increment: 1 } } });
}
