import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/db";
import { kampalaStart, kampalaToday } from "./format";

/**
 * Headline numbers for one landlord, or for everyone when landlordId is omitted. Everything about "due" and
 * "overdue" is for current tenants, so it matches the breakdowns (by age, by area, tenants list). What tenants
 * who have moved out still owe is counted separately (`pastArrears`) instead of being mixed in.
 *
 * Two different questions, never mixed: how much of THIS month's rent is paid (`due_month` - `left_month`), and how
 * much money came in this month for anything (`collected`, of which `olderDebts` settled earlier months).
 * Short stays are let by the night, so they are never "vacant" or "let": they are counted apart (`stays`).
 */
export async function portfolioStats(landlordId?: number) {
  const today = kampalaToday();
  const month = today.slice(0, 7);
  const monthStart = kampalaStart(month);
  const byProp: Prisma.UnitWhereInput = { property: { archivedAt: null, ...(landlordId ? { landlordId } : {}) } };
  const byLease: Prisma.LeaseWhereInput = landlordId ? { landlordId } : {};
  const current: Prisma.LeaseWhereInput = { ...byLease, status: "active" };
  const past: Prisma.LeaseWhereInput = { ...byLease, status: { not: "active" } };
  const late = { status: { not: "paid" }, dueDate: { lt: new Date(`${today}T00:00:00Z`) } };
  const [units, occupied, stays, properties, collected, older, overdueCharges, dueMonth, pastCharges] = await Promise.all([
    db.unit.count({ where: { ...byProp, mode: "long" } }),
    db.unit.count({ where: { ...byProp, mode: "long", status: "occupied" } }),
    db.unit.count({ where: { ...byProp, mode: "short" } }),
    db.property.count({ where: { archivedAt: null, ...(landlordId ? { landlordId } : {}) } }),
    db.payment.aggregate({ _sum: { amount: true }, where: { status: "success", paidAt: { gte: monthStart }, lease: byLease } }),
    db.allocation.aggregate({ _sum: { amount: true }, where: { payment: { status: "success", paidAt: { gte: monthStart }, lease: byLease }, charge: { dueDate: { lt: new Date(`${month}-01T00:00:00Z`) } } } }),
    db.charge.findMany({ where: { ...late, lease: current }, select: { amount: true, paid: true, leaseId: true } }),
    db.charge.aggregate({ _sum: { amount: true, paid: true }, where: { period: month, lease: current } }),
    db.charge.findMany({ where: { status: { not: "paid" }, lease: past }, select: { amount: true, paid: true, leaseId: true } }),
  ]);
  const sum = (cs: { amount: number; paid: number }[]) => cs.reduce((t, c) => t + c.amount - c.paid, 0);
  return {
    units, occupied, vacant: units - occupied, stays, properties,
    collected: collected._sum.amount ?? 0,
    olderDebts: older._sum.amount ?? 0,
    arrears: sum(overdueCharges),
    lateTenants: new Set(overdueCharges.map((c) => c.leaseId)).size,
    due_month: dueMonth._sum.amount ?? 0,
    left_month: (dueMonth._sum.amount ?? 0) - (dueMonth._sum.paid ?? 0),
    pastArrears: sum(pastCharges),
    pastTenants: new Set(pastCharges.map((c) => c.leaseId)).size,
  };
}
