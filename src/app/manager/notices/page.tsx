import { randomUUID } from "crypto";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { sendBuildingNotice } from "@/app/notice-actions";
import { NoticeText } from "@/components/NoticeText";
import { ConfirmSubmit } from "@/components/client";
import { Empty, Field, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { NOTICE_MAX } from "@/lib/building-notices";
import { fmtDateTime } from "@/lib/format";
import { mailConfigured } from "@/lib/mail";

/** One message to every tenant in a building, and what was sent before. */
export default async function BuildingNotices({ searchParams }: { searchParams: Promise<{ property?: string; sent?: string }> }) {
  await requireUser("manager");
  const sp = await searchParams;
  const [leases, sent] = await Promise.all([
    db.lease.findMany({ where: { status: "active", tenant: { status: "active" }, unit: { property: { archivedAt: null } } }, select: { tenantId: true, unit: { select: { property: { select: { id: true, name: true } } } } } }),
    db.buildingNotice.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { property: { select: { id: true, name: true } }, sentBy: { select: { name: true } } } }),
  ]);
  const places = new Map<number, { name: string; people: Set<number> }>();
  for (const l of leases) {
    const p = l.unit.property, at = places.get(p.id) ?? { name: p.name, people: new Set<number>() };
    places.set(p.id, at); at.people.add(l.tenantId);
  }
  const options = [...places].sort((a, b) => a[1].name.localeCompare(b[1].name));
  const picked = Number(sp.property) || undefined;
  const latest = sp.sent ? sent[0] : undefined;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Building notices" subtitle="One message to every tenant in a building." />
      {latest && <div role="status" className="mb-4 flex items-start gap-2 rounded-2xl bg-brand-50 p-4 text-sm text-brand-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> Sent to {latest.people} tenant{latest.people === 1 ? "" : "s"} at {latest.property.name}.</div>}
      {options.length ? (
        <form action={sendBuildingNotice} className="card space-y-4">
          <Field label="Building">
            <select name="propertyId" className="input" required defaultValue={picked && places.has(picked) ? picked : ""}>
              <option value="" disabled>Choose a building</option>
              {options.map(([id, p]) => <option key={id} value={id}>{p.name} ({p.people.size} tenant{p.people.size === 1 ? "" : "s"})</option>)}
            </select>
          </Field>
          <div><div className="label">Message</div><NoticeText max={NOTICE_MAX} /></div>
          {mailConfigured() && <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="email" className="mt-0.5 accent-brand-700" /> <span>Send it by email too <span className="block text-xs text-stone-500">For something important. Emails count towards the day&apos;s limit.</span></span></label>}
          <ConfirmSubmit message="Send this to every tenant in the building? It can't be taken back." className="btn-primary">Send to the building</ConfirmSubmit>
          <input type="hidden" name="formKey" value={randomUUID()} />
        </form>
      ) : <Empty title="No tenants to tell yet">Buildings appear here once they have tenants.</Empty>}
      {sent.length > 0 && (
        <section className="mt-6">
          <h2 className="h2 mb-2">Sent before</h2>
          <div className="card divide-y divide-stone-100 p-0">
            {sent.map((n) => (
              <div key={n.id} className="px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3"><Link href={`/manager/properties/${n.property.id}`} className="link text-sm">{n.property.name}</Link><span className="text-xs text-stone-500">{fmtDateTime(n.createdAt)}</span></div>
                <p className="mt-1 whitespace-pre-line break-words text-sm text-stone-700">{n.message}</p>
                <div className="mt-1 text-xs text-stone-500">To {n.people} tenant{n.people === 1 ? "" : "s"}{n.emailed ? `, ${n.emailed} by email too` : ""}{n.sentBy ? ` · ${n.sentBy.name}` : ""}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
