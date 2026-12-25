"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { fail } from "@/lib/flash";
import { notify, notifyManagers } from "@/lib/notify";
import { fmtDateTime } from "@/lib/format";
import { bookViewing, checkViewingTime, viewingTime } from "@/lib/viewings";

const refresh = () => revalidatePath("/", "layout");
/** A tenant / buyer asks to see a home at a chosen time. */
export async function requestViewing(fd: FormData) {
  const u = await requireUser();
  const r = await bookViewing(u, fd);
  if ("error" in r) return fail(r.error);
  refresh();
}

async function load(fd: FormData) {
  const u = await requireUser();
  const v = await db.viewing.findUnique({
    where: { id: Number(fd.get("id")) || 0 },
    include: { unit: { select: { label: true, property: { select: { name: true } } } }, saleListing: { select: { title: true } }, requester: { select: { name: true } }, host: { select: { name: true } } },
  });
  if (!v) return fail("Viewing not found");
  const role = u.role === "manager" ? "host" : v.requesterId === u.id ? "requester" : null;
  if (!role) return fail("Viewing not found");
  const what = v.unit ? `${v.unit.property.name} · ${v.unit.label}` : v.saleListing?.title ?? "the home";
  return { u, v, role, what };
}

/** Host confirms the asked time; or the requester accepts the host's suggested time. */
export async function confirmViewing(fd: FormData) {
  const { u, v, role, what } = await load(fd);
  if (!(role === "host" && v.status === "requested") && !(role === "requester" && v.status === "proposed")) return fail("This viewing can't be confirmed now");
  if (v.at <= new Date()) return fail("That time has passed. Suggest another one");
  await db.viewing.update({ where: { id: v.id }, data: { status: "confirmed" } });
  await audit(u.id, "viewing.confirmed", "viewing", v.id, what);
  const msg = `Viewing confirmed: ${what}, ${fmtDateTime(v.at)}.`;
  await (role === "host" ? notify(v.requesterId, msg, "/viewings") : notifyManagers(msg, "/viewings"));
  refresh();
}

/** Host suggests another time. */
export async function proposeViewing(fd: FormData) {
  const { u, v, role, what } = await load(fd);
  if (role !== "host" || !["requested", "confirmed"].includes(v.status)) return fail("You can't suggest a time for this viewing");
  const at = viewingTime(fd);
  const bad = checkViewingTime(at);
  if (bad) return fail(bad);
  const hostNote = String(fd.get("hostNote") ?? "").trim().slice(0, 300) || null;
  await db.viewing.update({ where: { id: v.id }, data: { status: "proposed", at: at!, hostNote } });
  await audit(u.id, "viewing.time_suggested", "viewing", v.id, `${what}, ${fmtDateTime(at)}`);
  await notify(v.requesterId, `CasaVilla suggested another time to view ${what}: ${fmtDateTime(at)}. Accept it or choose again.`, "/viewings");
  refresh();
}

/** Host declines (e.g. already let). */
export async function declineViewing(fd: FormData) {
  const { u, v, role, what } = await load(fd);
  if (role !== "host" || !["requested", "proposed", "confirmed"].includes(v.status)) return fail("This viewing can't be declined now");
  const hostNote = String(fd.get("hostNote") ?? "").trim().slice(0, 300) || null;
  await db.viewing.update({ where: { id: v.id }, data: { status: "declined", hostNote } });
  await audit(u.id, "viewing.declined", "viewing", v.id, what);
  await notify(v.requesterId, `CasaVilla can't do the viewing of ${what}${hostNote ? `: ${hostNote}` : ""}.`, "/viewings");
  refresh();
}

/** Either side calls it off. */
export async function cancelViewing(fd: FormData) {
  const { u, v, role, what } = await load(fd);
  if (!["requested", "proposed", "confirmed"].includes(v.status)) return fail("This viewing is already closed");
  await db.viewing.update({ where: { id: v.id }, data: { status: "cancelled" } });
  await audit(u.id, "viewing.cancelled", "viewing", v.id, what);
  const off = `${u.name} cancelled the viewing of ${what} (${fmtDateTime(v.at)}).`;
  await (role === "host" ? notify(v.requesterId, off, "/viewings") : notifyManagers(off, "/viewings"));
  refresh();
}
