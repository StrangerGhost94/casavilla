"use server";
import { readAmount } from "@/lib/amount";
import { randomBytes } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { notifyManagers } from "@/lib/notify";
import { initiateCharge, provider } from "@/lib/momo";
import { completePayment, failPayment, leaseBalance } from "@/lib/billing";
import { dateOnly, kampalaToday, networkFor, normalizePhone, ugx, isUgPhone } from "@/lib/format";
import { fail } from "@/lib/flash";
import { audit } from "@/lib/audit";
import { activeTenancy, fileRepair } from "@/lib/repairs";
import { MAX_ADVANCE_MONTHS } from "@/lib/rules";
import { SERVICE_CATEGORIES } from "@/db";
import { sameHome } from "@/lib/unit-kind";
import { date, id, isUniqueViolation, oneOf, reqText, text } from "@/lib/validate";

const MAX_OPEN_APPLICATIONS = 5;

export async function applyForUnit(fd: FormData) {
  const u = await requireUser("tenant");
  const unitId = id(fd, "unitId");
  const unit = await db.unit.findUnique({ where: { id: unitId }, include: { property: { include: { landlord: { select: { status: true } } } } } });
  if (!unit || unit.status !== "vacant" || !unit.listed || unit.property.landlord.status !== "active") return fail("This home is no longer available");
  if (unit.mode === "short") return fail("This is a short-stay home — book nights instead of applying");
  const current = await db.lease.findFirst({ where: { tenantId: u.id, unitId, status: "active" } });
  if (current) return fail("You already live here");
  // One application covers every unit exactly like this one (they're one listing), so it's never asked for twice.
  const dupe = await db.application.findFirst({ where: { tenantId: u.id, status: "pending", unit: sameHome(unit) } });
  if (!dupe) {
    const open = await db.application.count({ where: { tenantId: u.id, status: "pending" } });
    if (open >= MAX_OPEN_APPLICATIONS) return fail(`You already have ${open} applications waiting. Withdraw one before applying for another home.`);
    const moveIn = await date(fd, "moveIn", "a move-in date", true);
    if (moveIn && moveIn < kampalaToday()) return fail("The move-in date can't be in the past");
    try {
      const a = await db.application.create({
        data: { unitId, tenantId: u.id, message: await text(fd, "message", "your message", { optional: true, max: 1000 }), moveIn: moveIn ? dateOnly(moveIn) : null },
      });
      await audit(u.id, "application.sent", "application", a.id, `${unit.property.name} · ${unit.label}`);
    } catch (e) {
      if (!isUniqueViolation(e)) throw e; // a double-tap: the first application already went through
    }
    await notifyManagers(`${u.name} applied for ${unit.property.name} · ${unit.label}`, "/manager/applications");
  }
  redirect(`/listings/${unitId}?sent=1`);
}

export async function withdrawApplication(fd: FormData) {
  const u = await requireUser("tenant");
  const done = await db.application.updateMany({ where: { id: id(fd), tenantId: u.id, status: "pending" }, data: { status: "withdrawn" } });
  if (done.count) await audit(u.id, "application.withdrawn", "application", id(fd));
  revalidatePath("/tenant/applications");
}

export async function startPayment(_: { error?: string } | undefined, fd: FormData): Promise<{ error?: string } | undefined> {
  const u = await requireUser("tenant");
  const chargeId = id(fd, "chargeId");
  const c = await db.charge.findFirst({ where: { id: chargeId, lease: { tenantId: u.id } }, include: { lease: true } });
  if (!c) return { error: "Charge not found" };
  const owed = await leaseBalance(c.leaseId);
  if (c.lease.status !== "active" && owed <= 0) return { error: "This lease has ended and nothing is owed" };
  const max = c.lease.status === "active" ? owed + c.lease.rent * MAX_ADVANCE_MONTHS : owed;
  const amount = Math.round(readAmount(fd.get("amount")) ?? NaN);
  if (!Number.isFinite(amount) || amount < 500) return { error: "Enter an amount of at least UGX 500" };
  if (amount > max) return { error: c.lease.status === "active" ? `That's more than you owe plus ${MAX_ADVANCE_MONTHS} months in advance (max ${ugx(max)})` : `Your remaining balance is ${ugx(max)}` };
  const phone = normalizePhone(String(fd.get("phone") || ""));
  if (!isUgPhone(phone)) return { error: "Enter a valid Ugandan phone number" };
  const network = (String(fd.get("network")) || networkFor(phone)) as "mtn" | "airtel";
  if (!["mtn", "airtel"].includes(network)) return { error: "Choose MTN or Airtel" };
  const detected = networkFor(phone);
  if (detected && detected !== network) return { error: `${phone.replace("+256", "0")} looks like an ${detected === "mtn" ? "MTN" : "Airtel"} number — choose ${detected === "mtn" ? "MTN MoMo" : "Airtel Money"}` };

  // A second tap (or a retry) within 3 minutes reuses the request already sent to the phone.
  const recent = await db.payment.findFirst({
    where: { leaseId: c.leaseId, tenantId: u.id, status: "pending", amount, phone, createdAt: { gt: new Date(Date.now() - 3 * 60000) } },
  });
  if (recent) redirect(`/pay/${recent.reference}`);

  const reference = `CV${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString("hex").toUpperCase()}`;
  await db.payment.create({ data: { chargeId, leaseId: c.leaseId, tenantId: u.id, amount, method: network, phone, reference, status: "pending" } });
  const res = await initiateCharge({ reference, amount, phone, network, email: u.email!, name: u.name });
  if (!res.ok) {
    await db.payment.update({ where: { reference }, data: { status: "failed" } });
    return { error: res.error };
  }
  redirect(res.redirect || `/pay/${reference}`);
}

/** Sandbox only: lets you approve or decline a test payment without real money. */
export async function sandboxResolve(fd: FormData) {
  const u = await requireUser();
  if (provider !== "sandbox") return fail("Not available in live mode");
  const ref = String(fd.get("ref"));
  const p = await db.payment.findUnique({ where: { reference: ref } });
  if (!p || (p.tenantId !== u.id && u.role !== "manager")) return fail("Not found");
  if (fd.get("outcome") === "approve") await completePayment(p.id);
  else await failPayment(p.id);
  redirect(`/pay/${ref}`);
}

export async function createRequest(fd: FormData) {
  const u = await requireUser("tenant");
  const lease = await activeTenancy(u.id);
  if (!lease) return fail("You need an active lease to report a repair");
  const title = await reqText(fd, "title", "a short title", { max: 120 });
  const description = await reqText(fd, "description", "a description", { max: 3000 });
  const category = await oneOf(fd, "category", SERVICE_CATEGORIES, "category", "Other");
  const priority = await oneOf(fd, "priority", ["low", "normal", "urgent"] as const, "urgency", "normal");
  const id = await fileRepair(u.id, lease, { title, description, category, priority, photo: fd.get("photo") });
  redirect(`/tenant/requests/${id}`);
}
