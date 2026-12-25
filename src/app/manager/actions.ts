"use server";
import { FRESH_TRACK } from "@/lib/job-track";
import { inviteTenant, NO_PASSWORD } from "@/lib/tenant-import";
import { landlordCodeFor, replaceLandlordCode } from "@/lib/landlord-code";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, type User } from "@/db";
import { requireSuperAdmin, requireUser } from "@/lib/auth";
import { notify, notifyManagers } from "@/lib/notify";
import { normalizePhone, isEmail, isUgPhone } from "@/lib/format";
import { fail } from "@/lib/flash";
import { audit } from "@/lib/audit";
import { requireSignature } from "@/lib/signature";
import { requireChecklist } from "@/lib/checklist";
import { askForSuperAdmin, requestApproval, superAdminIds } from "@/lib/approvals";
import { runHousekeeping } from "@/lib/housekeeping";
import { checkIds, fixCheck } from "@/lib/integrity";
import { advanceOrder } from "@/lib/orders";
import { id, oneOf, reqText } from "@/lib/validate";
import { saveUpload } from "@/lib/uploads";

/** A percentage from a form, or null when it's missing or out of range. */
function pctOf(fd: FormData, k: string, max: number) {
  const raw = String(fd.get(k) ?? "").replace("%", "").trim();
  const pct = Number(raw);
  return raw === "" || !Number.isFinite(pct) || pct < 0 || pct > max ? null : Math.round(pct * 100) / 100;
}

/** The first of the two signatures on a new landlord. Nothing changes until a different super admin approves. */
async function askForLandlord(fd: FormData, me: User, u: User) {
  if (!me.superAdmin) return fail("Only super admins can approve a landlord and set their commission");
  if (!(await superAdminIds(me.id)).length) return fail("New landlords need two super admins, and you are the only one. Add the second one under People first");
  const checklist = await requireChecklist(fd, "landlord");
  const commissionPct = pctOf(fd, "commission", 50);
  if (commissionPct === null) return fail("Set the landlord's commission (0–50%) before approving them");
  const reason = await requireSignature(fd, me);
  // Kept with the landlord so the second super admin sees the same ID. Only the office can open it.
  const idFileId = await saveUpload(fd.get("idPhoto"), me.id, false);
  if (idFileId) await db.user.update({ where: { id: u.id }, data: { idFileId } });
  const r = await requestApproval(me, { kind: "landlord", entity: "user", entityId: u.id, summary: `New landlord ${u.name}, commission ${commissionPct}%`,
    payload: { landlordId: u.id, commissionPct, from: u.status === "suspended" ? "suspended" : "pending", checklist }, reason });
  if (!r.ok) return fail(r.error);
  revalidatePath("/", "layout");
  redirect(`/manager/people/${u.id}?ok=sent`);
}

export async function setUserStatus(fd: FormData) {
  const me = await requireUser("manager");
  const uid = id(fd);
  const status = await oneOf(fd, "status", ["active", "suspended", "pending"] as const, "status");
  if (uid === me.id) return fail("You can't change your own status");
  const before = await db.user.findUnique({ where: { id: uid } });
  if (!before) return fail("Person not found");
  if (before.status === status) return;
  // A landlord nobody has approved yet needs two super admins, including one who was suspended while waiting.
  if (before.role === "landlord" && status === "active" && (before.status === "pending" || !before.approvedAt)) return askForLandlord(fd, me, before);
  // Office accounts, and approving a new landlord (which sets their commission), are for super admins only.
  if (!me.superAdmin && before.role === "manager") return fail("Only a super admin can suspend or reactivate office accounts");
  if (!me.superAdmin && before.role === "agent" && before.status === "pending" && status === "active") return fail("Only a super admin can approve an agent and set their commission");
  // Approving follows the written checklist. Approving a service provider is otherwise routine; every other change
  // of status (suspending, reactivating, approving an agent) is also signed.
  const approving = before.status === "pending" && status === "active";
  if (approving && before.role === "agent" && !(before.idFileId && before.agreementFileId)) return fail("The agent must upload their ID and signed agreement first");
  const checklist = approving && (before.role === "provider" || before.role === "agent") ? await requireChecklist(fd, before.role) : null;
  const routine = approving && before.role === "provider";
  const reason = routine ? null : await requireSignature(fd, me);
  // Bringing back a super admin takes both super admins, like adding one.
  if (before.role === "manager" && before.superAdmin && status === "active") {
    const r = await askForSuperAdmin(me, before, reason!, true);
    if ("error" in r) return fail(r.error);
    if (r.done === "asked") { revalidatePath("/", "layout"); redirect(`/manager/people/${uid}?ok=sent`); }
  }
  // Approving an agent: their commissions are agreed at sign-up.
  let commissionPct: number | undefined, salesCommissionPct: number | undefined;
  if (approving && before.role === "agent") {
    const c = pctOf(fd, "commission", 50);
    if (c === null) return fail("Set the agent's commission (0–50%) before approving them");
    commissionPct = c;
    const sc = pctOf(fd, "salesCommission", 20);
    if (sc === null) return fail("Set CasaVilla's commission on the agent's sales (0–20%)");
    salesCommissionPct = sc;
  }
  const u = await db.user.update({ where: { id: uid }, data: { status, ...(commissionPct !== undefined ? { commissionPct } : {}), ...(salesCommissionPct !== undefined ? { salesCommissionPct } : {}) } });
  if (u.role === "landlord" && status === "active") await landlordCodeFor(u.id);
  await audit(me.id, `user.${status}`, "user", u.id, `${u.name} (${u.role}): ${before.status} → ${status}${commissionPct !== undefined ? `, commission ${commissionPct}%` : ""}${salesCommissionPct !== undefined ? `, sales ${salesCommissionPct}%` : ""}`, db,
    { reason, signed: !routine, before: { status: before.status, ...(commissionPct !== undefined ? { commissionPct: before.commissionPct } : {}) }, after: { status, ...(commissionPct !== undefined ? { commissionPct } : {}), ...(salesCommissionPct !== undefined ? { salesCommissionPct } : {}), ...(checklist ? { checklist } : {}) } });

  if (status === "active") {
    const link = `/${u.role}`;
    await notify(u.id, "Your CasaVilla account has been approved. Welcome aboard!", link);
  }
  if (status === "suspended" && u.role === "provider") {
    // Their unfinished jobs go back to "waiting for a provider" so the work still gets done.
    const jobs = await db.job.findMany({ where: { providerId: u.id, status: { in: ["assigned", "quoted", "accepted", "in_progress"] } } });
    for (const j of jobs) {
      await db.job.update({ where: { id: j.id }, data: { providerId: null, status: "open", quote: null, assignedAt: null, ...FRESH_TRACK } });
      await db.jobNote.create({ data: { jobId: j.id, authorId: me.id, body: `${u.businessName || u.name} was removed (account suspended). Waiting for a new provider.`, system: true } });
    }
    if (jobs.length) await notifyManagers(`${jobs.length} job(s) from ${u.businessName || u.name} need reassigning.`, "/manager/jobs");
    await db.product.updateMany({ where: { providerId: u.id }, data: { active: false } });
  }
  if (status === "suspended" && u.role === "agent") {
    // A suspended agent's listings and short stays come down straight away.
    await db.saleListing.updateMany({ where: { ownerId: u.id, status: { in: ["pending", "active", "under_offer"] } }, data: { status: "withdrawn", reviewNote: "Agent suspended" } });
    await db.unit.updateMany({ where: { property: { landlordId: u.id } }, data: { listed: false } });
  }
  if (status === "suspended" && u.role === "landlord") {
    await db.unit.updateMany({ where: { property: { landlordId: u.id }, status: "vacant" }, data: { listed: false } });
    const apps = await db.application.findMany({ where: { status: "pending", unit: { property: { landlordId: u.id } } } });
    await db.application.updateMany({ where: { id: { in: apps.map((a) => a.id) } }, data: { status: "rejected" } });
    for (const a of apps) await notify(a.tenantId, "A home you applied for is no longer available.", "/tenant/applications");
  }
  revalidatePath("/", "layout");
}

/** The email of a tenant the office added, until they choose a password. After that only they can change their account. */
export async function addTenantEmail(fd: FormData) {
  const me = await requireUser("manager");
  const u = await db.user.findFirst({ where: { id: id(fd), role: "tenant", status: "active", passwordHash: NO_PASSWORD }, select: { id: true, name: true, email: true } });
  if (!u) return fail("This tenant already signs in with their own password");
  const email = String(fd.get("email") || "").trim().toLowerCase();
  if (!isEmail(email) || email.length > 120) return fail("Enter a valid email");
  const other = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (other && other.id !== u.id) return fail("Someone already uses that email");
  const reason = await requireSignature(fd, me);
  await db.user.updateMany({ where: { id: u.id, passwordHash: NO_PASSWORD }, data: { email } });
  await inviteTenant(u.id);
  await audit(me.id, "user.email_added", "user", u.id, `${u.name} · ${email}`, db, { reason, signed: true, before: { email: u.email }, after: { email } });
  revalidatePath("/", "layout");
}

/** Someone in the office opened a WhatsApp reminder for this tenant (from the button, which can be pressed twice). */
export async function noteReminder(leaseId: number) {
  const me = await requireUser("manager");
  const l = Number.isInteger(leaseId) ? await db.lease.findUnique({ where: { id: leaseId }, select: { id: true, tenant: { select: { name: true } } } }) : null;
  if (!l || await db.auditLog.findFirst({ where: { action: "rent.reminder_whatsapp", entity: "lease", entityId: l.id, actorId: me.id, createdAt: { gt: new Date(Date.now() - 10 * 60000) } }, select: { id: true } })) return;
  await audit(me.id, "rent.reminder_whatsapp", "lease", l.id, l.tenant.name);
  revalidatePath("/manager/tenants", "layout");
}

/** Replaces a landlord's code (e.g. it was shared with the wrong people). The old code stops working at once. */
export async function newLandlordCode(fd: FormData) {
  const me = await requireSuperAdmin();
  const u = await db.user.findFirst({ where: { id: id(fd), role: "landlord" }, select: { id: true, name: true, landlordCode: true } });
  if (!u) return fail("Landlord not found");
  const reason = await requireSignature(fd, me);
  const code = await replaceLandlordCode(u.id);
  await audit(me.id, "landlord.code_replaced", "user", u.id, `${u.name}: ${u.landlordCode ?? "none"} → ${code}`, db, { reason, signed: true });
  revalidatePath("/", "layout");
}

/** The other super admins hear about every change to who has office access. */
async function tellSuperAdmins(exceptId: number, message: string, link: string) {
  for (const uid of await superAdminIds(exceptId)) await notify(uid, message, link, { important: true });
}

export async function createStaff(fd: FormData) {
  const me = await requireSuperAdmin();
  const email = String(fd.get("email") || "").trim().toLowerCase();
  if (!isEmail(email)) return fail("Enter a valid email");
  const password = String(fd.get("password") || "");
  if (password.length < 8) return fail("Password must be at least 8 characters");
  const phone = normalizePhone(String(fd.get("phone") || ""));
  if (!isUgPhone(phone)) return fail("Enter a valid Ugandan phone number");
  if (await db.user.findUnique({ where: { email } })) return fail("Someone already uses that email");
  const name = await reqText(fd, "name", "a name", { max: 100 });
  const reason = await requireSignature(fd, me);
  // Everyone starts as staff. Super admin access is a separate step that two super admins sign.
  const u = await db.user.create({ data: { name, email, phone, passwordHash: await bcrypt.hash(password, 10), role: "manager", status: "active", mustChangePassword: true } });
  await audit(me.id, "user.staff_created", "user", u.id, `${u.name} · ${email}`, db, { reason, signed: true });
  await tellSuperAdmins(me.id, `${me.name} added an office account: ${u.name} (staff).`, `/manager/people/${u.id}`);
  if (fd.get("superAdmin") === "on") await makeSuperAdmin(me, u, reason);
  revalidatePath("/manager/people");
}

/** Asks the other super admin, or does it at once when this is the first super admin setting up the second. */
async function makeSuperAdmin(me: User, u: User, reason: string) {
  const r = await askForSuperAdmin(me, u, reason);
  if ("error" in r) return fail(r.error);
  revalidatePath("/", "layout");
  if (r.done === "asked") redirect(`/manager/people/${u.id}?ok=sent`);
  await db.user.update({ where: { id: u.id }, data: { superAdmin: true } });
  await audit(me.id, "user.super_admin_on", "user", u.id, `${u.name} · ${u.email}`, db, { reason, signed: true, before: { superAdmin: false }, after: { superAdmin: true } });
}

/** Makes a staff account a super admin (two super admins sign), or back to ordinary staff. A super admin can't change their own level, so one always remains. */
export async function setSuperAdmin(fd: FormData) {
  const me = await requireSuperAdmin();
  const u = await db.user.findFirst({ where: { id: id(fd), role: "manager" } });
  if (!u) return fail("Staff account not found");
  if (u.id === me.id) return fail("You can't change your own level");
  const reason = await requireSignature(fd, me);
  if (fd.get("on") === "1") {
    if (u.superAdmin) return fail(`${u.name} is already a super admin`);
    if (u.status !== "active") return fail("Reactivate this account first");
    return makeSuperAdmin(me, u, reason);
  }
  if (!u.superAdmin) return;
  await db.user.update({ where: { id: u.id }, data: { superAdmin: false } });
  await audit(me.id, "user.super_admin_off", "user", u.id, `${u.name} · ${u.email}`, db, { reason, signed: true, before: { superAdmin: true }, after: { superAdmin: false } });
  await tellSuperAdmins(me.id, `${me.name} removed ${u.name} as a super admin.`, `/manager/people/${u.id}`);
  revalidatePath("/", "layout");
}

export async function generateCharges() {
  await requireUser("manager");
  await runHousekeeping(true);
  revalidatePath("/manager", "layout");
}

export async function runMaintenance() {
  const me = await requireSuperAdmin();
  const r = await runHousekeeping(true);
  await audit(me.id, "system.housekeeping", "system", null, JSON.stringify(r));
  revalidatePath("/", "layout");
}

export async function repairCheck(fd: FormData) {
  const me = await requireSuperAdmin();
  const check = String(fd.get("check"));
  if (!checkIds.includes(check)) return fail("Unknown check");
  const n = await fixCheck(check);
  await audit(me.id, "system.repair", "system", null, `${check}: ${n} row(s)`);
  revalidatePath("/", "layout");
}

export async function managerOrder(fd: FormData) {
  const me = await requireUser("manager");
  const status = await oneOf(fd, "status", ["confirmed", "delivered", "cancelled"] as const, "status");
  await advanceOrder(id(fd), status, me.id);
  revalidatePath("/manager/orders");
}
