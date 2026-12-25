import "server-only";
import type { Prisma } from "@prisma/client";
import { notify } from "@/lib/notify";
import { sameHome } from "@/lib/unit-kind";

/**
 * A unit was just let. The new tenant's other applications close. Everyone else who asked for this unit keeps their
 * place if another unit exactly like it is still on offer (the marketplace shows them as one home, so they asked for
 * the kind, not the door); otherwise theirs closes too. Upcoming viewings move the same way.
 * Call inside the transaction, after the unit is claimed; then `tellApplicants` once it's saved.
 */
export async function passOnApplications(tx: Prisma.TransactionClient, unitId: number, tenantId: number, approvedId?: number) {
  const not = approvedId ? { id: { not: approvedId } } : {};
  await tx.application.updateMany({ where: { status: "pending", tenantId, ...not }, data: { status: "rejected" } });
  const waiting = await tx.application.findMany({ where: { status: "pending", unitId, ...not }, orderBy: { createdAt: "asc" }, select: { id: true, tenantId: true } });
  const unit = await tx.unit.findUniqueOrThrow({ where: { id: unitId }, include: { property: { select: { name: true } } } });
  const free = await tx.unit.findMany({ where: { ...sameHome(unit), id: { not: unitId }, listed: true, status: "vacant" }, orderBy: { id: "asc" }, select: { id: true, label: true } });
  const elsewhere = free.length ? await tx.application.findMany({ where: { status: "pending", unitId: { in: free.map((f) => f.id) }, tenantId: { in: waiting.map((w) => w.tenantId) } }, select: { tenantId: true, unitId: true } }) : [];
  const closed: number[] = [], moved: { tenantId: number; label: string }[] = [];
  let next = 0;
  for (const w of waiting) {
    const already = elsewhere.find((e) => e.tenantId === w.tenantId);
    // Spread over the free units, so the office can approve them one after another.
    const to = already ? free.find((f) => f.id === already.unitId)! : free.length ? free[next++ % free.length] : null;
    await tx.application.update({ where: { id: w.id }, data: to && !already ? { unitId: to.id } : { status: "rejected" } });
    if (to) moved.push({ tenantId: w.tenantId, label: to.label }); else closed.push(w.tenantId);
  }
  const viewers: { tenantId: number; label: string }[] = [];
  if (free.length) {
    const coming = { unitId, status: { in: ["requested", "proposed", "confirmed"] }, at: { gt: new Date() }, requesterId: { not: tenantId } };
    for (const v of await tx.viewing.findMany({ where: coming, select: { requesterId: true } })) viewers.push({ tenantId: v.requesterId, label: free[0].label });
    await tx.viewing.updateMany({ where: coming, data: { unitId: free[0].id } });
  }
  return { property: unit.property.name, label: unit.label, closed, moved, viewers };
}

export async function tellApplicants(r: Awaited<ReturnType<typeof passOnApplications>>) {
  const { property, label } = r;
  for (const t of r.closed) await notify(t, `${property} · ${label} has been let to another tenant. Similar homes are still available.`, "/listings");
  for (const m of r.moved) await notify(m.tenantId, `${property} · ${label} has been let, but ${m.label} there is the same kind of home at the same rent. Your application now stands for ${m.label}.`, "/tenant/applications");
  for (const v of r.viewers) await notify(v.tenantId, `Your viewing at ${property} still stands. ${label} has been let, so you'll see ${v.label}, the same kind of home.`, "/viewings");
}
