"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { fail } from "@/lib/flash";
import { dateOnly, fmtDate, ymd } from "@/lib/format";
import { leavingDayProblem, STAYING } from "@/lib/leaving";
import { notify, notifyManagers } from "@/lib/notify";
import { date, id } from "@/lib/validate";

const refresh = () => revalidatePath("/", "layout");
const withHome = { tenant: { select: { name: true } }, unit: { select: { label: true, mode: true, property: { select: { name: true } } } } } as const;
const homeOf = (l: { unit: { label: string; property: { name: string } } }) => `${l.unit.property.name} · ${l.unit.label}`;

async function leavingDay(fd: FormData) {
  const on = (await date(fd, "leavingOn", "the day of moving out"))!;
  const problem = leavingDayProblem(on);
  if (problem) return fail(problem);
  return on;
}

/** The tenant tells the office they are moving out, or changes the day while the office hasn't confirmed it. */
export async function giveNotice(fd: FormData) {
  const u = await requireUser("tenant");
  const on = await leavingDay(fd);
  const l = await db.lease.findFirst({ where: { tenantId: u.id, status: "active" }, include: withHome });
  if (!l) return fail("You don't have a current lease");
  const changed = !!l.leavingOn;
  if (l.leavingOn && ymd(l.leavingOn) === on) return refresh(); // sent twice
  const done = await db.lease.updateMany({ where: { id: l.id, status: "active", leavingOkAt: null }, data: { leavingOn: dateOnly(on), leavingAskedAt: new Date() } });
  if (!done.count) return fail("CasaVilla has already confirmed your day. Contact the office to change it");
  await audit(u.id, changed ? "lease.notice_changed" : "lease.notice_given", "lease", l.id, `moving out ${on}`);
  await notifyManagers(`${u.name} ${changed ? "changed their moving-out day" : "is moving out"}: ${homeOf(l)}, ${fmtDate(on)}. Please confirm the day.`, `/manager/tenants/${l.id}`, undefined, { important: true });
  refresh();
}

/** The tenant changed their mind, before the office confirmed. */
export async function withdrawNotice() {
  const u = await requireUser("tenant");
  const l = await db.lease.findFirst({ where: { tenantId: u.id, status: "active", leavingOn: { not: null } }, include: withHome });
  if (!l) return refresh();
  const done = await db.lease.updateMany({ where: { id: l.id, status: "active", leavingOkAt: null }, data: STAYING });
  if (!done.count) return fail("CasaVilla has already confirmed your day. Contact the office to change it");
  await audit(u.id, "lease.notice_withdrawn", "lease", l.id, `was moving out ${ymd(l.leavingOn!)}`);
  await notifyManagers(`${u.name} is staying after all: ${homeOf(l)}.`, `/manager/tenants/${l.id}`);
  refresh();
}

/** The office confirms the day (or records one the tenant told them), and chooses whether to show the home early. */
export async function confirmNotice(fd: FormData) {
  const u = await requireUser("manager");
  const on = await leavingDay(fd);
  const l = await db.lease.findUnique({ where: { id: id(fd) }, include: withHome });
  if (!l || l.status !== "active") return fail("This lease has already ended");
  if (on < ymd(l.startDate)) return fail("The day can't be before the lease started");
  const shown = fd.get("shown") === "on" && l.unit.mode === "long";
  const news = !l.leavingOkAt || ymd(l.leavingOn!) !== on;
  const done = await db.lease.updateMany({
    where: { id: l.id, status: "active" },
    data: { leavingOn: dateOnly(on), leavingAskedAt: l.leavingAskedAt ?? new Date(), leavingOkAt: news ? new Date() : l.leavingOkAt, leavingShown: shown },
  });
  if (!done.count) return fail("This lease has already ended");
  await audit(u.id, "lease.notice_confirmed", "lease", l.id, `moving out ${on}${shown ? "; shown as free from that day" : ""}`);
  if (news) {
    await notify(l.tenantId, `Your moving-out day is confirmed: ${homeOf(l)}, ${fmtDate(on)}. The CasaVilla office will check the home with you and settle your account.`, "/tenant/lease");
    await notify(l.landlordId, `${homeOf(l)}: the tenant is moving out on ${fmtDate(on)}. CasaVilla will look for the next one.`, `/landlord/tenants/${l.id}`);
  }
  refresh();
}

/** The tenant is staying: the notice is taken back by the office. */
export async function cancelNotice(fd: FormData) {
  const u = await requireUser("manager");
  const l = await db.lease.findUnique({ where: { id: id(fd) }, include: withHome });
  if (!l || l.status !== "active") return fail("This lease has already ended");
  if (!l.leavingOn) return refresh();
  if (!(await db.lease.updateMany({ where: { id: l.id, status: "active", leavingOn: { not: null } }, data: STAYING })).count) return refresh();
  await audit(u.id, "lease.notice_cancelled", "lease", l.id, `was moving out ${ymd(l.leavingOn)}`);
  await notify(l.tenantId, `Your moving-out notice for ${homeOf(l)} is cancelled, so your lease carries on as before.`, "/tenant/lease");
  if (l.leavingOkAt) await notify(l.landlordId, `${homeOf(l)}: the tenant is staying after all.`, `/landlord/tenants/${l.id}`);
  refresh();
}
