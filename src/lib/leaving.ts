import type { Prisma } from "@prisma/client";
import { dateOnly, kampalaToday } from "./format";

/** No notice: the tenant is staying. */
export const STAYING = { leavingOn: null, leavingAskedAt: null, leavingOkAt: null, leavingShown: false };

/** Tenants who said they are moving out and wait for the office to confirm the day. */
export const leavingToConfirm = (): Prisma.LeaseWhereInput => ({ status: "active", leavingOn: { not: null }, leavingOkAt: null });
/** The agreed day has passed but the lease hasn't been ended and settled. */
export const leavingToSettle = (): Prisma.LeaseWhereInput => ({ status: "active", leavingOkAt: { not: null }, leavingOn: { lt: dateOnly(kampalaToday()) } });

/** How far ahead a move-out can be set. */
export const LEAVING_MAX_DAYS = 365;
export const lastLeavingDay = () => new Date(Date.parse(`${kampalaToday()}T00:00:00Z`) + LEAVING_MAX_DAYS * 86_400_000).toISOString().slice(0, 10);
export const leavingDayProblem = (on: string) => on < kampalaToday() ? "Choose today or a later day" : on > lastLeavingDay() ? "Choose a day within the next 12 months" : null;
