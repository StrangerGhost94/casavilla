import "server-only";
import { db, SERVICE_CATEGORIES } from "@/db";
import { notifyManagers } from "@/lib/notify";
import { saveUpload } from "@/lib/uploads";
import { audit } from "@/lib/audit";
import { triage } from "@/lib/insights";

export type Category = (typeof SERVICE_CATEGORIES)[number];
export type Priority = "low" | "normal" | "urgent";
export type RepairInput = { title: string; description: string; category: Category; priority: Priority; photo: FormDataEntryValue | null };

export const activeTenancy = (tenantId: number) =>
  db.lease.findFirst({ where: { tenantId, status: "active" }, include: { unit: { include: { property: true } } } });
type Tenancy = NonNullable<Awaited<ReturnType<typeof activeTenancy>>>;

/**
 * Files a tenant's repair report and tells the office. Used by the report form and by reports written offline
 * and sent later (/api/offline/repair). Returns the job id; the same problem reported twice in a day returns the
 * first report instead of a duplicate.
 */
export async function fileRepair(userId: number, lease: Tenancy, r: RepairInput): Promise<number> {
  const dup = await db.job.findFirst({ where: { requesterId: userId, title: { equals: r.title, mode: "insensitive" }, status: { notIn: ["done", "cancelled"] }, createdAt: { gt: new Date(Date.now() - 86400000) } }, select: { id: true } });
  if (dup) return dup.id;

  let { category, priority } = r;
  const t = triage(`${r.title} ${r.description}`);
  const notes: string[] = [];
  if (t.urgent && priority !== "urgent") { priority = "urgent"; notes.push("Marked urgent automatically — the description mentions a safety risk or loss of water/power."); }
  if (category === "Other" && t.category) { category = t.category as Category; notes.push(`Filed under ${t.category} based on the description.`); }

  const photoId = await saveUpload(r.photo, userId, false, true);
  const job = await db.job.create({
    data: {
      requesterId: userId, landlordId: lease.landlordId, propertyId: lease.unit.propertyId, unitId: lease.unitId, locationId: lease.unit.property.locationId,
      category, title: r.title, description: r.description, priority, photoId,
      notes: notes.length ? { create: notes.map((body) => ({ authorId: userId, body, system: true })) } : undefined,
    },
  });
  await notifyManagers(`Repair request (${job.priority}) at ${lease.unit.property.name} · ${lease.unit.label}: ${job.title}`, `/manager/jobs/${job.id}`, undefined, { important: job.priority === "urgent" });
  await audit(userId, "job.created", "job", job.id, `${r.title} (${priority})`);
  return job.id;
}
