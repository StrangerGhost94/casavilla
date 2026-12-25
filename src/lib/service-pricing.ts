/**
 * How each kind of work is priced. Every provider sets their own amounts; this file only says which questions fit the
 * trade, and adds the answers up. Shared by the booking form (live total) and the server (the total that counts).
 */
export type Opt = { key: string; label: string };
type Count = Opt & { unit: string; max: number };
export type Repeat = "weekly" | "biweekly" | "monthly" | "quarterly";
export type Slot = "morning" | "afternoon" | "evening";
export type Template = {
  /** Shown to providers: why this way of pricing. */
  how: string;
  /** tiers: pick one size. tasks: pick any jobs, with a number of each. visit: come and look first, then quote. */
  kind: "tiers" | "tasks" | "visit";
  ask: string;
  options: Opt[];
  /** A visit fee: added once to picked tasks, or charged alone when the customer isn't sure what is wrong. */
  callout?: string;
  addons?: Opt[];
  counts?: Count[];
  /** Percent extras: the customer picks these… */
  extras?: Opt[];
  /** …and these add themselves from the day and time chosen. */
  auto?: ("sameday" | "evening")[];
  repeats?: Repeat[];
  /** What the provider ticks off while working (picked tasks and add-ons are added to it). */
  work: string[];
  note?: string;
};

export const REPEAT: Record<Repeat, { label: string; days?: number; months?: number; off: number }> = {
  weekly: { label: "Every week", days: 7, off: 15 }, biweekly: { label: "Every 2 weeks", days: 14, off: 10 },
  monthly: { label: "Every month", months: 1, off: 0 }, quarterly: { label: "Every 3 months", months: 3, off: 0 },
};
export const SLOT: Record<Slot, string> = { morning: "Morning (8am–12)", afternoon: "Afternoon (12–5pm)", evening: "Evening (5–8pm)" };
const SLOT_ENDS: Record<Slot, number> = { morning: 12, afternoon: 17, evening: 20 };
/** Times of day that can still be booked: for today, only those that aren't over yet in Kampala. */
export function slotsLeft(today: boolean, now = new Date()): Slot[] {
  const hour = Number(now.toLocaleTimeString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Kampala" }).slice(0, 2));
  return (Object.keys(SLOT) as Slot[]).filter((s) => !today || hour < SLOT_ENDS[s]);
}
export const AUTO: Record<string, string> = { sameday: "Same-day booking", evening: "Evening visit" };

const o = (key: string, label: string): Opt => ({ key, label });
const MATERIALS = "Parts and materials are not included. The provider agrees them with you before buying.";
const HOMES = [o("studio", "Single room / studio"), o("b1", "1 bedroom"), o("b2", "2 bedrooms"), o("b3", "3 bedrooms"), o("b4", "4 bedrooms or more")];

const VISIT: Template = { how: "Every job is different, so charge for the visit, then send a written price.", kind: "visit", ask: "", options: [], callout: "Site visit", auto: ["sameday"], work: ["Looked at the job", "Agreed the price", "Did the work"], note: "The provider looks first, then sends a price for you to approve. The visit fee is part of that price." };

export const TEMPLATES: Record<string, Template> = {
  Cleaning: {
    how: "One flat price by bedrooms and bathrooms, with extras to tap and money off for regular cleans.", kind: "tiers", ask: "How big is the home?",
    options: [o("studio", "Single room / studio"), o("b1", "1 bedroom, 1 bathroom"), o("b2", "2 bedrooms, 2 bathrooms"), o("b3", "3 bedrooms"), o("b4", "4 bedrooms or more")],
    counts: [{ key: "bath", label: "Extra bathrooms", unit: "bathroom", max: 6 }],
    addons: [o("oven", "Deep oven clean"), o("fridge", "Inside the fridge"), o("laundry", "Laundry & ironing"), o("windows", "Interior windows")],
    extras: [o("deep", "Heavy-duty / deep clean"), o("move", "Move-in / move-out clean")], auto: ["sameday"], repeats: ["weekly", "biweekly", "monthly"],
    work: ["Dusting and sweeping", "Kitchen", "Bathrooms", "Floors mopped", "Rubbish taken out"],
  },
  Plumbing: {
    how: "A visit fee plus a fixed price for each common job. If the customer isn't sure, only the visit fee is charged until you quote.", kind: "tasks", ask: "What needs doing?",
    options: [o("leak", "Fix a leaking tap or pipe"), o("drain", "Unblock a sink or drain"), o("toilet", "Unblock or repair a toilet"), o("tap", "Fit a tap or shower mixer"), o("basin", "Fit a sink or toilet"), o("heater", "Fit or repair a water heater"), o("tank", "Water tank or pump")],
    callout: "Visit fee", auto: ["sameday", "evening"], work: ["Found the problem"], note: MATERIALS,
  },
  Electrical: {
    how: "A visit fee plus a fixed price for each common job. If the customer isn't sure, only the visit fee is charged until you quote.", kind: "tasks", ask: "What needs doing?",
    options: [o("socket", "Repair or fit a socket or switch"), o("light", "Fit a light"), o("fan", "Fit a ceiling fan"), o("breaker", "Breaker or fuse box"), o("yaka", "Yaka meter fault"), o("room", "Wire one room"), o("cooker", "Connect a cooker or heater")],
    callout: "Visit fee", auto: ["sameday", "evening"], work: ["Found the problem", "Tested that it is safe"], note: MATERIALS,
  },
  Carpentry: {
    how: "A visit fee plus a fixed price for each common job. Custom furniture is quoted after the visit.", kind: "tasks", ask: "What needs doing?",
    options: [o("lock", "Fix a door, hinge or lock"), o("door", "Fit a new door"), o("cupboard", "Repair a cupboard or wardrobe"), o("shelf", "Put up a shelf"), o("assemble", "Assemble furniture"), o("window", "Repair a window frame")],
    callout: "Visit fee", auto: ["sameday"], work: ["Measured and checked"], note: MATERIALS,
  },
  Painting: {
    how: "A price for each room or surface, so the customer sees the total before you come.", kind: "tasks", ask: "What should be painted?",
    options: [o("small", "Bedroom or small room"), o("large", "Sitting room or large room"), o("wet", "Kitchen or bathroom"), o("ceiling", "Ceiling (each room)"), o("door", "Door or window frame"), o("outside", "Outside wall (each m²)")],
    callout: "Visit and measuring", extras: [o("paint", "Provider brings the paint"), o("repair", "Cracks or damp to repair first")], work: ["Walls prepared", "First coat", "Second coat", "Cleaned up"], note: "Without “provider brings the paint”, you supply it.",
  },
  "Pest control": {
    how: "One price per treatment by home size, more for stubborn pests, less for regular treatment.", kind: "tiers", ask: "How big is the home?", options: HOMES,
    addons: [o("compound", "Compound / outside"), o("follow", "Follow-up visit"), o("store", "Store or servants' quarters")], extras: [o("bedbugs", "Bedbugs"), o("termites", "Termites")], auto: ["sameday"], repeats: ["monthly", "quarterly"],
    work: ["Checked where the pests are", "Treated inside", "Explained the safety steps"], note: "Ask how long to stay out of the rooms after treatment.",
  },
  Gardening: {
    how: "One price per visit by plot size, with money off for regular care.", kind: "tiers", ask: "How big is the compound?",
    options: [o("s", "Small (up to 50 × 50 ft)"), o("m", "50 × 100 ft"), o("l", "100 × 100 ft"), o("xl", "Bigger than 100 × 100 ft")],
    addons: [o("hedge", "Trim hedges"), o("tree", "Prune trees"), o("beds", "Weed flower beds"), o("waste", "Take the waste away")], extras: [o("over", "Very overgrown")], auto: ["sameday"], repeats: ["weekly", "biweekly", "monthly"],
    work: ["Grass cut", "Edges trimmed", "Compound swept"],
  },
  Moving: {
    how: "One price by home size with the truck, the crew and the first 10 km, then a price for each extra km and floor.", kind: "tiers", ask: "What are you moving?",
    options: [...HOMES, o("office", "Small office")],
    counts: [{ key: "km", label: "Distance beyond 10 km", unit: "km", max: 600 }, { key: "floor", label: "Floors without a lift", unit: "floor", max: 20 }],
    addons: [o("pack", "Packing"), o("boxes", "Boxes and wrapping"), o("assemble", "Take apart and put together furniture")], auto: ["sameday"],
    work: ["Everything loaded", "On the road", "Everything unloaded", "Checked nothing is missing"], note: "Includes the truck, the crew and the first 10 km.",
  },
  Security: {
    how: "A monthly price for each guard and shift, or a price for each piece of equipment fitted.", kind: "tasks", ask: "What do you need?",
    options: [o("day", "Day guard (a month)"), o("night", "Night guard (a month)"), o("full", "24-hour guarding (a month)"), o("event", "Guard for an event (a shift)"), o("cctv", "CCTV camera fitted"), o("alarm", "Alarm fitted")],
    callout: "Site check", extras: [o("armed", "Armed guard")], repeats: ["monthly"], work: ["Site checked", "Guard or equipment in place"], note: "Equipment itself is not included unless the provider says so.",
  },
  "Interior design": {
    how: "A visit fee, then a design price for each room. Furniture and fittings are quoted after.", kind: "tasks", ask: "Which rooms?",
    options: [o("sitting", "Sitting room design"), o("bedroom", "Bedroom design"), o("kitchen", "Kitchen design"), o("office", "Office design")],
    callout: "Visit and advice", work: ["Measured the rooms", "First design shared", "Final design agreed"], note: "The price is for the design. Furniture and fitting are quoted separately.",
  },
  Structural: VISIT,
  Other: { how: "Charge by the hour, plus a visit fee if you need one.", kind: "tasks", ask: "How many hours?", options: [o("hour", "Hour of work")], callout: "Visit fee", auto: ["sameday"], work: [], note: MATERIALS },
};
export const templateFor = (category: string): Template => TEMPLATES[category] ?? VISIT;

/** What one provider charges for one service. Anything they left blank is not offered. */
export type Pricing = { base: Record<string, number>; callout?: number; addons: Record<string, number>; counts: Record<string, number>; pct: Record<string, number>; off: Partial<Record<Repeat, number>> };
export type Choices = { tier?: string; tasks?: Record<string, number>; addons?: string[]; counts?: Record<string, number>; extras?: string[]; repeat?: Repeat | null };
export type When = { sameDay: boolean; slot: Slot };
export type Line = { label: string; amount: number };
export type Priced = { ok: true; lines: Line[]; total: number; needsQuote: boolean; work: string[] } | { ok: false; error: string };
/** Kept on the job: what was chosen, the prices that day, and what the customer has agreed to pay so far. */
export type PriceDetail = { choices: Choices; pricing: Pricing; lines: Line[]; agreed: number; needsQuote: boolean };

/** To the nearest 500 shillings, so nobody needs small coins. */
const tidy = (n: number) => Math.round(n / 500) * 500;
const has = (r: Record<string, number> | undefined, k: string) => !!r && Object.hasOwn(r, k) && r[k] > 0;

/** Can this service be booked at a price without asking first? */
export function hasPrices(category: string, p: Pricing | null | undefined): p is Pricing {
  if (!p) return false;
  const t = templateFor(category);
  return t.options.some((x) => has(p.base, x.key)) || (t.kind !== "tiers" && !!p.callout);
}
/** The lowest price a customer could pay: shown as "From …". */
export function lowest(category: string, p: Pricing): number | null {
  const prices = templateFor(category).options.filter((x) => has(p.base, x.key)).map((x) => p.base[x.key] + (p.callout ?? 0));
  if (p.callout) prices.push(p.callout);
  return prices.length ? Math.min(...prices) : null;
}

export function priceJob(category: string, p: Pricing, c: Choices, when: When): Priced {
  const t = templateFor(category), lines: Line[] = [], work = [...t.work];
  const no = (error: string): Priced => ({ ok: false, error });
  let needsQuote = false;
  if (t.kind === "tiers") {
    const x = t.options.find((y) => y.key === c.tier);
    if (!x || !has(p.base, x.key)) return no("Choose a size");
    lines.push({ label: x.label, amount: p.base[x.key] });
  } else {
    const picked = Object.entries(c.tasks ?? {}).filter(([, n]) => n > 0);
    for (const [k, n] of picked) {
      const x = t.options.find((y) => y.key === k);
      if (!x || !has(p.base, k) || !Number.isInteger(n) || n > 500) return no("Choose from the jobs listed");
      const label = n > 1 ? `${x.label} × ${n}` : x.label;
      lines.push({ label, amount: p.base[k] * n });
      work.push(label);
    }
    if (!picked.length) { if (!p.callout) return no("Choose what needs doing"); needsQuote = true; }
    if (p.callout) lines.unshift({ label: t.callout ?? "Visit fee", amount: p.callout });
  }
  for (const x of t.counts ?? []) {
    const n = c.counts?.[x.key] ?? 0;
    if (!n) continue;
    if (!has(p.counts, x.key) || !Number.isInteger(n) || n < 0 || n > x.max) return no(`Check “${x.label.toLowerCase()}”`);
    lines.push({ label: `${x.label}: ${n} ${x.unit}${n > 1 && x.unit !== "km" ? "s" : ""}`, amount: p.counts[x.key] * n });
  }
  for (const k of new Set(c.addons ?? [])) {
    const x = t.addons?.find((y) => y.key === k);
    if (!x || !has(p.addons, k)) return no("One of the extras is no longer offered");
    lines.push({ label: x.label, amount: p.addons[k] });
    work.push(x.label);
  }
  // Percentages are worked out on the job itself, never on each other.
  const job = lines.reduce((s, l) => s + l.amount, 0);
  const pct = (label: string, n: number) => lines.push({ label: `${label} (${n > 0 ? "+" : "−"}${Math.abs(n)}%)`, amount: tidy((job * n) / 100) });
  for (const k of new Set(c.extras ?? [])) {
    const x = t.extras?.find((y) => y.key === k);
    if (!x || !has(p.pct, k)) return no("One of the choices is no longer offered");
    pct(x.label, p.pct[k]);
  }
  for (const k of t.auto ?? []) if ((k === "sameday" ? when.sameDay : when.slot === "evening") && has(p.pct, k)) pct(AUTO[k], p.pct[k]);
  if (c.repeat) {
    if (!t.repeats?.includes(c.repeat) || needsQuote) return no("This can't be booked as a regular visit");
    const off = p.off[c.repeat];
    if (off) pct(`${REPEAT[c.repeat].label} discount`, -off);
  }
  return { ok: true, lines, total: lines.reduce((s, l) => s + l.amount, 0), needsQuote, work };
}

/** The day of the next regular visit: later than today, keeping the same weekday or date. Dates are YYYY-MM-DD. */
export function nextVisitDate(last: string, repeat: Repeat, today: string): string {
  const r = REPEAT[repeat], from = new Date(`${last}T00:00:00Z`);
  for (let i = 1; ; i++) {
    const d = new Date(from);
    if (r.days) d.setUTCDate(d.getUTCDate() + r.days * i);
    else {
      const day = d.getUTCDate();
      d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + r.months! * i);
      d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
    }
    const s = d.toISOString().slice(0, 10);
    if (s > today) return s;
  }
}

/**
 * Best value for one job: 60% rating, 40% price. A few reviews can't beat many: everyone starts from three 4-star
 * reviews, and real ones move them from there.
 */
export function rankValue<T extends { price: number | null; rating: number | null; ratings: number }>(rows: T[]): (T & { score: number })[] {
  const cheapest = Math.min(...rows.map((r) => r.price ?? Infinity));
  return rows.map((r) => {
    const stars = ((r.rating ?? 0) * r.ratings + 4 * 3) / (r.ratings + 3);
    return { ...r, score: 0.6 * (stars / 5) + 0.4 * (r.price ? cheapest / r.price : 0) };
  }).sort((a, b) => Number(b.price != null) - Number(a.price != null) || b.score - a.score);
}

/** Choices sent by the booking form, cleaned: only known shapes get through, and priceJob checks each against the price list. */
export function readChoices(raw: string): Choices {
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return {}; }
  if (!j || typeof j !== "object") return {};
  const c = j as Record<string, unknown>;
  const words = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 20) : []);
  const nums = (v: unknown) => Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter((e): e is [string, number] => typeof e[1] === "number").slice(0, 20));
  return {
    ...(typeof c.tier === "string" ? { tier: c.tier } : {}), tasks: nums(c.tasks), addons: words(c.addons), counts: nums(c.counts), extras: words(c.extras),
    repeat: typeof c.repeat === "string" && Object.hasOwn(REPEAT, c.repeat) ? (c.repeat as Repeat) : null,
  };
}
