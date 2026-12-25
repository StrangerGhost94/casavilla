import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/db";
import { audit } from "./audit";
import { emailHtml, mailConfigured, queueEmail } from "./mail";
import { notifyAll } from "./notify";
import { SITE } from "./seo";
import { NO_PASSWORD } from "./tenant-import";

export const NOTICE_MAX = 500;
/** How long a notice stays on the tenant's first screen. It stays on their notices page after that. */
export const NOTICE_HOME_DAYS = 7;

/** Tenants living in a building now. */
export const livingIn = (propertyId: number): Prisma.LeaseWhereInput => ({ status: "active", unit: { propertyId }, tenant: { status: "active" } });

/** Sends one message to every tenant in the building: in the app and on their phone, and by email when asked. */
export async function sendNotice(o: { propertyId: number; message: string; email: boolean; formKey: string; byId: number }) {
  const p = await db.property.findFirst({ where: { id: o.propertyId, archivedAt: null }, select: { id: true, name: true } });
  if (!p) return { error: "Choose the building" };
  const leases = await db.lease.findMany({ where: livingIn(p.id), distinct: ["tenantId"], select: { tenantId: true, tenant: { select: { email: true, messageOptIn: true, passwordHash: true } } } });
  if (!leases.length) return { error: `${p.name} has no tenants on CasaVilla to tell` };
  // Tenants who agreed to messages and have been in (someone the office added but never invited gets no email).
  const mail = o.email && mailConfigured() ? leases.filter((l) => l.tenant.email && l.tenant.messageOptIn && l.tenant.passwordHash !== NO_PASSWORD) : [];
  // The form's own key is claimed first: pressing Send twice makes one notice.
  const made = await db.buildingNotice.createMany({ data: [{ propertyId: p.id, message: o.message, sentById: o.byId, people: leases.length, emailed: mail.length, formKey: o.formKey }], skipDuplicates: true });
  if (!made.count) return { ok: true as const, people: 0 };
  const n = await db.buildingNotice.findUniqueOrThrow({ where: { formKey: o.formKey }, select: { id: true } });
  await notifyAll(leases.map((l) => ({ key: `building:${n.id}`, userId: l.tenantId, message: `${p.name}: ${o.message}`, link: "/tenant/notices" })));
  for (const l of mail) await queueEmail({ to: l.tenant.email, subject: `Notice for ${p.name}`, html: emailHtml({ title: `Notice for ${p.name}`, lines: o.message.split(/\n+/), button: { label: "Open CasaVilla", href: `${SITE}/tenant/notices` } }) });
  await audit(o.byId, "property.notice_sent", "property", p.id, `to ${leases.length} tenant${leases.length === 1 ? "" : "s"}: ${o.message}`);
  return { ok: true as const, people: leases.length };
}

/** Notices for a tenant's building since they moved in, newest first. */
export const noticesFor = (l: { startDate: Date; unit: { propertyId: number } }, since?: Date) =>
  db.buildingNotice.findMany({
    where: { propertyId: l.unit.propertyId, createdAt: { gte: since && since > l.startDate ? since : l.startDate } },
    orderBy: { createdAt: "desc" }, take: 30, select: { id: true, message: true, createdAt: true },
  });
