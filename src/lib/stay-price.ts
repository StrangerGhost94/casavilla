// What a short stay costs, which nights can be picked, and what a guest gets back when they cancel.
// Plain rules with no database, so the booking form shows exactly what the server will charge.

export type Special = { from: string; to: string; price: number; label?: string | null };
export type StayRates = { nightlyRate: number | null; weekendRate?: number | null; weeklyPct?: number; monthlyPct?: number; cleaningFee: number; specials?: Special[] };

export const WEEK = 7, MONTH = 28, MAX_NIGHTS = 90, DAYS_AHEAD = 365;
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const nightsBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
/** Friday and Saturday nights. */
export const isWeekend = (d: string) => [5, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());

/** The price of one night: a special date first, then the weekend price, then the usual price. */
export function nightPrice(r: StayRates, d: string) {
  const s = r.specials?.find((x) => x.from <= d && d <= x.to);
  return s?.price ?? (r.weekendRate && isWeekend(d) ? r.weekendRate : r.nightlyRate ?? 0);
}

/** Nights at their own prices, less the weekly or monthly discount, plus one cleaning fee. */
export function quote(r: StayRates, checkIn: string, checkOut: string) {
  const nights = Math.max(0, nightsBetween(checkIn, checkOut));
  const prices = Array.from({ length: nights }, (_, i) => nightPrice(r, addDays(checkIn, i)));
  const nightsTotal = prices.reduce((a, b) => a + b, 0);
  const weekly = r.weeklyPct ?? 0, pct = nights >= MONTH ? Math.max(r.monthlyPct ?? 0, weekly) : nights >= WEEK ? weekly : 0;
  const discount = Math.round((nightsTotal * pct) / 100);
  return { nights, prices, nightsTotal, pct, discount, cleaningFee: r.cleaningFee, total: nightsTotal - discount + r.cleaningFee };
}

/** [150000, 150000, 200000] → 2 × 150,000 and 1 × 200,000, in the order they first come. */
export function priceLines(prices: number[]) {
  const m = new Map<number, number>();
  for (const p of prices) m.set(p, (m.get(p) ?? 0) + 1);
  return [...m].map(([price, n]) => ({ price, n }));
}

/** Can a stay start this day? Its shortest allowed length must be free. */
export function canStart(d: string, taken: Set<string>, today: string, minNights: number) {
  if (d < today || d > addDays(today, DAYS_AHEAD)) return false;
  for (let i = 0; i < minNights; i++) if (taken.has(addDays(d, i))) return false;
  return true;
}
/** The last day a stay from `start` can end: the morning the next guest arrives, or the longest stay. */
export function lastOut(start: string, taken: Set<string>) {
  for (let i = 0; i < MAX_NIGHTS; i++) if (taken.has(addDays(start, i))) return addDays(start, i);
  return addDays(start, MAX_NIGHTS);
}

// ── Cancelling ──────────────────────────────────────────────────────────────
export const POLICIES = {
  standard: { name: "Standard", days: 2, text: "Full refund up to 2 days before check-in. After that, the first night is kept." },
  flexible: { name: "Flexible", days: 1, text: "Full refund up to the day before check-in. After that, the first night is kept." },
  moderate: { name: "Moderate", days: 5, text: "Full refund up to 5 days before check-in. After that, the first night and half of the other nights are kept." },
  strict: { name: "Strict", days: 14, text: "Full refund up to 14 days before check-in, then half of the nights up to 7 days before. After that, the nights aren't refunded." },
} as const;
export type Policy = keyof typeof POLICIES;
export const POLICY_KEYS = Object.keys(POLICIES) as Policy[];
export const policyOf = (k: string) => POLICIES[k as Policy] ?? POLICIES.standard;
/** The last day a guest can cancel for a full refund, or null when it has already passed. */
export function freeUntil(policy: string, checkIn: string, today: string) {
  const d = addDays(checkIn, -policyOf(policy).days);
  return d >= today ? d : null;
}

type Paid = { cancelPolicy: string; checkIn: string; nights: number; nightly: number; nightPrices: number[]; discount: number; cleaningFee: number; total: number };
/** What the guest gets back if they cancel today. Cleaning is always given back: nobody stayed. */
export function guestRefund(b: Paid, today: string) {
  if (freeUntil(b.cancelPolicy, b.checkIn, today)) return b.total;
  const nights = b.total - b.cleaningFee; // what the nights cost after any discount
  const prices = b.nightPrices.length ? b.nightPrices : Array(b.nights).fill(b.nightly) as number[];
  const full = prices.reduce((a, c) => a + c, 0);
  const first = full ? Math.round((prices[0] * nights) / full) : 0;
  const kept = b.cancelPolicy === "strict" ? (nightsBetween(today, b.checkIn) >= 7 ? Math.ceil(nights / 2) : nights)
    : b.cancelPolicy === "moderate" ? first + Math.ceil((nights - first) / 2) : first;
  return Math.max(0, b.total - kept);
}

// ── Where it is ─────────────────────────────────────────────────────────────
/** A point near the home, not the home: the middle of a square about 1 km wide. Shown until someone books. */
export const roughSpot = (lat: number, lng: number) => ({ lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100 });
export const ROUGH_METRES = 800;

/** How long after leaving a guest can review, and how soon before arriving the entry details show. */
export const REVIEW_DAYS = 14, ARRIVAL_DAYS = 2;
