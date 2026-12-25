/** Allowed status changes. Anything not listed here is refused, so records can't jump into impossible states. */
export const JOB_FLOW: Record<string, string[]> = {
  open: ["assigned", "cancelled"],
  assigned: ["assigned", "quoted", "accepted", "open", "cancelled"],
  quoted: ["assigned", "accepted", "in_progress", "cancelled"],
  accepted: ["assigned", "quoted", "open", "in_progress", "cancelled"],
  in_progress: ["assigned", "quoted", "done", "cancelled"],
  done: ["open", "assigned"],
  cancelled: ["open", "assigned"],
};

export const ORDER_FLOW: Record<string, string[]> = {
  placed: ["confirmed", "cancelled"],
  confirmed: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export const canMove = (flow: Record<string, string[]>, from: string, to: string) => (flow[from] ?? []).includes(to);

export const JOB_LABEL: Record<string, string> = {
  open: "Waiting for a provider", assigned: "Waiting for provider to accept", quoted: "Quote awaiting approval",
  accepted: "Accepted — work not started", in_progress: "Work in progress", done: "Completed", cancelled: "Cancelled",
};

/** Who pays for a job: direct bookings are paid by whoever booked; repair requests by the landlord. */
export const payerOf = (j: { serviceId: number | null; landlordId: number | null; requesterId: number }) =>
  j.serviceId ? j.requesterId : j.landlordId ?? j.requesterId;

export const CHARGE_KINDS = ["utility", "repair", "other"] as const;
export const CHARGE_KIND_LABEL: Record<string, string> = {
  rent: "Rent", deposit: "Deposit", late_fee: "Late fee", utility: "Utility bill", repair: "Repair / damage", other: "Other",
};

/** Days of grace after the due date before a late fee is added. */
export const LATE_FEE_GRACE_DAYS = 7;
/** Pending mobile-money payments older than this are closed as failed. */
export const PAYMENT_TIMEOUT_MIN = 30;
/** Tenants can pay ahead by up to this many months of rent. */
export const MAX_ADVANCE_MONTHS = 6;

/** Features a landlord can tick for a unit (shown on listings and in the tenancy agreement). */
export const AMENITIES = ["Water (NWSC)", "Water tank", "Yaka power", "Solar backup", "Parking", "Security / askari", "CCTV", "Wi-Fi", "Balcony", "Garden", "Tiled floors", "Fitted kitchen", "Wardrobes", "Hot shower", "Gated", "Pet friendly"] as const;

/** What landlords spend money on, for expenses and monthly statements. */
export const EXPENSE_CATEGORIES = ["Repairs & maintenance", "Security", "Garbage collection", "Cleaning", "Utilities (landlord paid)", "Management fee", "Property rates & taxes", "Insurance", "Legal & agency", "Other"] as const;

/**
 * Uganda rental income tax for individuals (Income Tax Act): 12% of gross rental income above UGX 2,820,000 a year,
 * with no expenses deducted. Companies are taxed differently (30% of net). Shown as an estimate only.
 */
export const RENTAL_TAX = { rate: 0.12, threshold: 2_820_000 } as const;

/** What a charge was for, in words: "Rent · September 2026", "Deposit", "Utility bill · October 2026". */
export function chargeLabel(kind: string, period?: string | null) {
  const base = CHARGE_KIND_LABEL[kind] ?? "Payment";
  if (!period || !/^\d{4}-\d{2}$/.test(period)) return base;
  const [y, m] = period.split("-").map(Number);
  return `${base} · ${new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}`;
}

/** The pay button's wording for the next thing owed. */
export const payLabel = (kind?: string) => (kind === "rent" ? "Pay rent" : kind === "deposit" ? "Pay deposit" : "Pay now");
