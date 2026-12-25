"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { initiateCharge, provider } from "@/lib/momo";
import { networkFor, normalizePhone, isUgPhone } from "@/lib/format";
import { fail } from "@/lib/flash";
import { audit } from "@/lib/audit";
import { blockDates, cancelBooking, confirmBooking, failBooking, holdBooking, reviewStay, setSpecial } from "@/lib/stays";
import { date, id, int, text } from "@/lib/validate";

export type StayState = { error?: string } | undefined;

/** Guest books nights: hold the dates, send the Mobile Money prompt, then wait on the payment page. */
export async function bookStay(_: StayState, fd: FormData): Promise<StayState> {
  const u = await requireUser();
  if (fd.get("agree") !== "on") return { error: "Please accept the house rules, the cancellation rule and paying for the whole stay up front" };
  const phone = normalizePhone(String(fd.get("phone") || u.phone));
  if (!isUgPhone(phone)) return { error: "Enter a valid Ugandan Mobile Money number" };
  const network = (String(fd.get("network")) || networkFor(phone)) as "mtn" | "airtel";
  if (!["mtn", "airtel"].includes(network)) return { error: "Choose MTN or Airtel" };
  const detected = networkFor(phone);
  if (detected && detected !== network) return { error: `${phone.replace("+256", "0")} looks like an ${detected === "mtn" ? "MTN" : "Airtel"} number` };
  const b = await holdBooking(u, id(fd, "unitId"), String(fd.get("checkIn") || ""), String(fd.get("checkOut") || ""), Number(fd.get("guests")) || 1, network, phone, Number(fd.get("seen")) || undefined);
  if ("error" in b) return { error: b.error };
  await audit(u.id, "booking.started", "booking", b.id, `${b.nights} night${b.nights === 1 ? "" : "s"} from ${String(fd.get("checkIn"))}, not paid yet`);
  const res = await initiateCharge({ reference: b.reference, amount: b.total, phone, network, email: u.email!, name: u.name, returnPath: `/stays/pay/${b.reference}` });
  if (!res.ok) { await failBooking(b.id); return { error: res.error }; }
  redirect(res.redirect || `/stays/pay/${b.reference}`);
}

/** Test mode only: approve or decline a booking payment. */
export async function sandboxStay(fd: FormData) {
  const u = await requireUser();
  if (provider !== "sandbox") return fail("Not available in live mode");
  const b = await db.booking.findUnique({ where: { reference: String(fd.get("ref")) } });
  if (!b || (b.guestId !== u.id && u.role !== "manager")) return fail("Booking not found");
  if (fd.get("outcome") === "approve") await confirmBooking(b.id); else await failBooking(b.id);
  redirect(`/stays/pay/${b.reference}`);
}

export async function cancelStay(fd: FormData) {
  const u = await requireUser();
  const r = await cancelBooking(id(fd), u, await text(fd, "reason", "a reason", { optional: true, max: 300 }));
  if ("error" in r && r.error) return fail(r.error);
  revalidatePath("/", "layout");
}

export async function blockStayDates(fd: FormData) {
  const u = await requireUser("manager", "agent");
  const r = await blockDates(u, id(fd, "unitId"), String(fd.get("from") || ""), String(fd.get("to") || ""), await text(fd, "note", "a note", { optional: true, max: 200 }));
  if ("error" in r && r.error) return fail(r.error);
  revalidatePath("/", "layout");
}

/** The guest's stars and words, after the stay. */
export async function rateStay(fd: FormData) {
  const u = await requireUser();
  const r = await reviewStay(u, id(fd), await int(fd, "rating", "a rating", { min: 1, max: 5 }), await text(fd, "review", "your review", { optional: true, max: 500 }));
  if ("error" in r && r.error) return fail(r.error);
  revalidatePath("/", "layout");
}

/** The office hides (or shows again) the words of a review. The stars always count. */
export async function hideReview(fd: FormData) {
  const u = await requireUser("manager");
  const hide = fd.get("hide") === "1", b = id(fd);
  const done = await db.booking.updateMany({ where: { id: b, rating: { not: null } }, data: { reviewHidden: hide } });
  if (!done.count) return fail("Review not found");
  await audit(u.id, hide ? "booking.review_hidden" : "booking.review_shown", "booking", b);
  revalidatePath("/", "layout");
}

export async function addSpecialPrice(fd: FormData) {
  const u = await requireUser("manager");
  const s = { from: (await date(fd, "from", "the first night"))!, to: (await date(fd, "to", "the last night"))!, price: await int(fd, "price", "the price a night", { min: 5000, max: 20_000_000 }), label: await text(fd, "label", "a name", { optional: true, max: 40 }) };
  const unitId = id(fd, "unitId");
  const r = await setSpecial(unitId, s, fd.get("all") === "on");
  if ("error" in r) return fail(r.error!);
  await audit(u.id, "unit.special_price", "unit", unitId, `${s.label ? `${s.label}: ` : ""}${s.from} to ${s.to} at ${s.price.toLocaleString("en-UG")}, ${r.places} place${r.places === 1 ? "" : "s"}`);
  revalidatePath("/", "layout");
}

export async function removeSpecialPrice(fd: FormData) {
  const u = await requireUser("manager");
  const s = await db.stayRate.findUnique({ where: { id: id(fd) } });
  if (!s) return fail("That price was already removed");
  await db.stayRate.deleteMany({ where: { id: s.id } });
  await audit(u.id, "unit.special_price_removed", "unit", s.unitId, s.label ?? "");
  revalidatePath("/", "layout");
}

/** Gate, keys, Wi-Fi. The activity log says it changed, never what it says. */
export async function saveArrival(fd: FormData) {
  const u = await requireUser("manager");
  const unitId = id(fd, "unitId"), arrivalInfo = await text(fd, "arrivalInfo", "the arrival details", { optional: true, max: 1500 });
  if (!(await db.unit.count({ where: { id: unitId, mode: "short" } }))) return fail("Unit not found");
  if (arrivalInfo) await db.stayArrival.upsert({ where: { unitId }, create: { unitId, arrivalInfo }, update: { arrivalInfo } });
  else await db.stayArrival.deleteMany({ where: { unitId } });
  await audit(u.id, "unit.arrival_details", "unit", unitId, arrivalInfo ? "Changed" : "Removed");
  revalidatePath("/", "layout");
}
