import "server-only";
import type { User } from "@prisma/client";
import { db } from "@/db";
import { activeLease } from "@/app/tenant/lib";
import { chargesSummary } from "@/components/Ledger";
import { portfolioStats } from "@/components/Portfolio";
import { ensureChargesFor, paidAhead } from "@/lib/billing";
import { kampalaToday, ymd } from "@/lib/format";
import { chargeLabel } from "@/lib/rules";
import { receiptData } from "@/lib/receipts";
import { lastMonths, monthName, statement } from "@/lib/statements";
import { landlordCodeFor } from "@/lib/landlord-code";
import { CONTACT, OFFICE } from "@/lib/social";

/**
 * What a tenant's or landlord's phone keeps for offline use (served by /api/offline/data, stored by
 * components/OfflineSync.tsx, shown by app/offline). The same figures as the live screens, nothing more:
 * no other people's phone numbers and no documents.
 */
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const office = { name: OFFICE.name, phone: CONTACT.phones[0].replace(/\s/g, "") };

async function receipt(id: number, u: User) {
  const r = await receiptData(id, u, true);
  if (!r) return null;
  return {
    id: r.p.id, receiptNo: r.p.receiptNo, paidAt: iso(r.p.paidAt), amount: r.p.amount, status: r.p.status, method: r.method,
    lines: r.lines, credit: r.credit, balance: r.balance, property: r.property, unit: r.unit, address: r.address,
    tenant: r.tenant.name, recordedBy: r.recordedBy,
    brand: { name: r.brand.displayName, address: r.brand.address, phone: r.brand.phone, email: r.brand.email, accent: r.brand.accentColor, showCasaVilla: r.brand.showCasaVilla },
  };
}

export async function tenantSnapshot(u: User) {
  const lease = await activeLease(u.id, true);
  const repairs = await db.job.findMany({
    where: { requesterId: u.id }, orderBy: { createdAt: "desc" }, take: 20,
    select: { id: true, title: true, status: true, priority: true, category: true, createdAt: true },
  });
  const base = { kind: "tenant" as const, name: u.name, office, repairs: repairs.map((j) => ({ ...j, createdAt: iso(j.createdAt) })) };
  if (!lease) return { ...base, lease: null };
  const l = lease.l;
  const year = kampalaToday().slice(0, 4);
  const [{ owed, next }, ahead, charges, payments, paidYear] = await Promise.all([
    chargesSummary(l.id),
    paidAhead(l),
    db.charge.findMany({ where: { leaseId: l.id }, orderBy: { dueDate: "desc" }, take: 24 }),
    db.payment.findMany({ where: { leaseId: l.id, status: { in: ["success", "reversed"] } }, orderBy: { paidAt: "desc" }, take: 12, select: { id: true } }),
    db.payment.aggregate({ _sum: { amount: true }, _count: true, where: { leaseId: l.id, status: "success", paidAt: { gte: new Date(`${year}-01-01T00:00:00+03:00`) } } }),
  ]);
  const receipts = (await Promise.all(payments.map((p) => receipt(p.id, u)))).filter((r) => r !== null);
  const today = kampalaToday();
  return {
    ...base,
    lease: {
      property: lease.property, unit: lease.unit, location: lease.location, status: l.status,
      start: iso(l.startDate), end: iso(l.endDate), rent: l.rent, deposit: l.deposit, dueDay: l.dueDay, lateFeePct: l.lateFeePct,
      settlement: l.settlement,
    },
    money: {
      owed, year, paidYear: paidYear._sum.amount ?? 0,
      next: next ? { label: chargeLabel(next.kind, next.period), due: ymd(next.dueDate), overdue: ymd(next.dueDate) < today } : null,
      paidUpTo: ahead?.label ?? null, credit: ahead?.credit ?? 0,
    },
    charges: charges.map((c) => ({ id: c.id, label: chargeLabel(c.kind, c.period), due: ymd(c.dueDate), amount: c.amount, paid: c.paid, status: c.status })),
    receipts,
  };
}

export async function landlordSnapshot(u: User) {
  await ensureChargesFor("landlord", u.id);
  const today = kampalaToday();
  const [thisMonth, lastMonth] = lastMonths(2);
  const [s, vacant, rentRoll, recent, leases, properties, current, previous, code] = await Promise.all([
    portfolioStats(u.id),
    db.unit.count({ where: { status: "vacant", property: { landlordId: u.id, archivedAt: null } } }),
    db.lease.aggregate({ _sum: { rent: true }, where: { landlordId: u.id, status: "active" } }),
    db.payment.findMany({
      where: { status: "success", lease: { landlordId: u.id } }, orderBy: { paidAt: "desc" }, take: 10,
      select: { id: true, amount: true, paidAt: true, method: true, tenant: { select: { name: true } }, charge: { select: { kind: true, period: true } } },
    }),
    db.lease.findMany({
      where: { landlordId: u.id, status: "active" }, orderBy: [{ unit: { property: { name: "asc" } } }, { unit: { label: "asc" } }],
      select: { id: true, rent: true, tenant: { select: { name: true } }, unit: { select: { label: true, property: { select: { name: true } } } }, charges: { where: { status: { not: "paid" } }, select: { amount: true, paid: true, dueDate: true } } },
    }),
    db.property.findMany({
      where: { landlordId: u.id, archivedAt: null }, orderBy: { name: "asc" },
      select: { id: true, name: true, location: true, units: { select: { status: true, mode: true } } },
    }),
    statement(u.id, thisMonth),
    statement(u.id, lastMonth),
    landlordCodeFor(u.id),
  ]);
  const sum = (st: Awaited<ReturnType<typeof statement>>) => ({
    month: st.month, label: monthName(st.month), income: st.income, deposits: st.deposits, commission: st.commission,
    commissionPct: st.commissionPct, spent: st.spent, net: st.net, arrears: st.arrears,
    byProperty: st.properties.map((p) => ({ name: p.name, amount: st.byProperty.get(p.id) ?? 0 })).filter((p) => p.amount > 0),
  });
  return {
    kind: "landlord" as const, name: u.name, office, code,
    stats: { ...s, vacant, rentRoll: rentRoll._sum.rent ?? 0 },
    recent: recent.map((p) => ({ id: p.id, tenant: p.tenant.name, label: chargeLabel(p.charge.kind, p.charge.period), paidAt: iso(p.paidAt), method: p.method, amount: p.amount })),
    tenants: leases.map((l) => ({
      id: l.id, name: l.tenant.name, property: l.unit.property.name, unit: l.unit.label, rent: l.rent,
      owed: l.charges.reduce((t, c) => t + c.amount - c.paid, 0),
      overdue: l.charges.filter((c) => ymd(c.dueDate) < today).reduce((t, c) => t + c.amount - c.paid, 0),
    })),
    statements: [sum(current), sum(previous)],
    properties: properties.map((p) => {
      const long = p.units.filter((x) => x.mode === "long");
      return { id: p.id, name: p.name, location: p.location, units: long.length, occupied: long.filter((x) => x.status === "occupied").length, stays: p.units.length - long.length };
    }),
  };
}

export type TenantSnapshot = Awaited<ReturnType<typeof tenantSnapshot>>;
export type LandlordSnapshot = Awaited<ReturnType<typeof landlordSnapshot>>;
export type Snapshot = TenantSnapshot | LandlordSnapshot;
