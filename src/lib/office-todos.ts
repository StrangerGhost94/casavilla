import "server-only";
import { db } from "@/db";
import { accessReviewThisMonth, unclosedCashDays } from "./controls";
import { noPhotos, toVerify } from "./queries";
import { refundsToPay } from "./stays";
import { leavingToConfirm, leavingToSettle } from "./leaving";
import { viewingsToAnswer } from "./closing";
import { ugx } from "./format";
import { portfolioStats } from "./portfolio-stats";
import { failingChecks } from "./integrity";
import { missingCount } from "./efris";
import { FOR_OFFICE } from "./sale-twins";

export type Todo = { key: string; href: string; count: number; label: string; tone: "red" | "gold" | "blue"; group: string };
/** Staff can't do these themselves; they see them so they can remind a super admin. */
export const REMIND = "Remind a super admin";

/** Everything waiting for one office person: the dashboard's To do list, and the one Telegram sends (lib/todo-alerts.ts). */
export async function officeTodos(me: { id: number; superAdmin: boolean }): Promise<Todo[]> {
  const [s, pending, apps, unassigned, efris, build, saleReview, viewings, verify, dataIssues, reported, leavingAsks, unsettled, photoless, refunds, approvals, cash, reviewed] = await Promise.all([
    portfolioStats(),
    db.user.count({ where: { status: "pending" } }),
    db.application.count({ where: { status: "pending" } }).then(async (n) => n + await db.tenantLink.count({ where: { status: "pending" } })),
    db.job.count({ where: { providerId: null, status: { notIn: ["done", "cancelled"] } } }),
    missingCount(),
    db.buildRequest.count({ where: { status: "new" } }),
    db.saleListing.count({ where: FOR_OFFICE }),
    db.viewing.count({ where: viewingsToAnswer() }),
    // Listed homes nobody from CasaVilla has visited yet (the "Verified" badge sells them).
    db.property.count({ where: toVerify() }),
    failingChecks(),
    db.saleListing.count({ where: { reports: { some: { status: "new" } } } }),
    db.lease.count({ where: leavingToConfirm() }),
    db.lease.count({ where: leavingToSettle() }),
    db.property.count({ where: noPhotos() }),
    refundsToPay(),
    // Super admins' own duties: decisions others are waiting on, cash to sign off, the monthly access review.
    db.approvalRequest.count({ where: { status: "pending", ...(me.superAdmin ? { requestedById: { not: me.id } } : {}) } }),
    unclosedCashDays(),
    accessReviewThisMonth(),
  ]);
  const mine = me.superAdmin;
  return [
    { key: "approvals", href: "/manager/approvals", count: approvals, label: mine ? "Requests waiting for your approval" : "Approvals for them to sign", tone: "red", group: mine ? "Money" : REMIND },
    { key: "cash", href: "/manager/cash", count: cash, label: mine ? "Days of cash to count & close" : "Days of cash not yet closed", tone: "red", group: mine ? "Money" : REMIND },
    { key: "refunds", href: "/manager/stays#refunds", count: refunds, label: "Short-stay refunds to pay", tone: "red", group: "Money" },
    { key: "late", href: "/manager/tenants", count: s.lateTenants, label: "Tenants behind on rent", tone: "red", group: "Money" },
    { key: "unsettled", href: "/manager/tenants?show=leaving", count: unsettled, label: "Moved out? End the lease & settle", tone: "red", group: "Money" },
    { key: "efris", href: "/manager/efris", count: efris, label: "Payments waiting for an EFRIS receipt", tone: "gold", group: "Money" },
    { key: "former", href: "/manager/tenants#former", count: s.pastTenants, label: s.pastArrears ? `Former tenants who still owe (${ugx(s.pastArrears)})` : "Former tenants who still owe", tone: "gold", group: "Money" },
    { key: "people", href: "/manager/people?status=pending", count: pending, label: "Landlords & providers to approve", tone: "blue", group: "People" },
    { key: "applications", href: "/manager/applications", count: apps, label: "Applications & tenants to connect", tone: "blue", group: "People" },
    { key: "leaving", href: "/manager/tenants?show=leaving", count: leavingAsks, label: "Moving-out notices to confirm", tone: "blue", group: "People" },
    { key: "build", href: "/manager/build", count: build, label: "New build requests to call back", tone: "blue", group: "People" },
    { key: "viewings", href: "/viewings", count: viewings, label: "Viewing requests to confirm", tone: "blue", group: "People" },
    { key: "sale", href: "/manager/sale?tab=review", count: saleReview, label: "Listings for sale to check", tone: "blue", group: "Listings & properties" },
    { key: "reported", href: "/manager/sale?tab=reported", count: reported, label: "Listings reported by the public", tone: "red", group: "Listings & properties" },
    { key: "verify", href: "/manager/properties?show=verify", count: verify, label: "Listed properties to visit & verify", tone: "gold", group: "Listings & properties" },
    { key: "photos", href: "/manager/properties?show=photos", count: photoless, label: "Homes on offer with no photos", tone: "gold", group: "Listings & properties" },
    { key: "jobs", href: "/manager/jobs", count: unassigned, label: "Repairs with no provider", tone: "gold", group: "Listings & properties" },
    { key: "review", href: "/manager/access-review", count: reviewed ? 0 : 1, label: "Monthly access review due", tone: "gold", group: mine ? "Checks" : REMIND },
    { key: "health", href: "/manager/health", count: dataIssues, label: "Data checks needing attention", tone: "gold", group: "Checks" },
  ];
}
