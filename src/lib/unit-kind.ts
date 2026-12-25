// "4 × 1-bedroom" is saved as four units, because each one gets its own tenant, rent and repairs. To someone looking
// for a home they are one thing: one card, one set of photos. These are the rules for which units are "the same".

type Layout = { propertyId: number; mode: string; bedrooms: number; bathrooms: number; selfContained: boolean; furnished: boolean };

/** Units that look the same inside, so one set of photos is true for all of them (rents may differ by floor). Nightly stays are fitted out differently from monthly homes, so they never share. */
export const layoutKey = (u: Layout) => [u.propertyId, u.mode, u.bedrooms, u.bathrooms, u.selfContained, u.furnished].join("|");
/** Homes to rent whose cards would read the same: same layout, same rent. */
export const homeKey = (u: Layout & { rent: number }) => `${layoutKey(u)}|${u.rent}`;
/** Short stays whose cards would read the same. */
export const stayKey = (u: Layout & { nightlyRate: number | null; weekendRate: number | null; weeklyPct: number; monthlyPct: number; cancelPolicy: string; cleaningFee: number; maxGuests: number; minNights: number; specials?: { from: string; to: string; price: number }[] }) =>
  [layoutKey(u), u.nightlyRate, u.weekendRate, u.weeklyPct, u.monthlyPct, u.cancelPolicy, u.cleaningFee, u.maxGuests, u.minNights, ...(u.specials ?? []).map((s) => `${s.from}:${s.to}:${s.price}`)].join("|");

/** `homeKey` as a database condition: the units that are the same home as this one (itself included). */
export const sameHome = (u: Layout & { rent: number }) =>
  ({ propertyId: u.propertyId, mode: "long", bedrooms: u.bedrooms, bathrooms: u.bathrooms, selfContained: u.selfContained, furnished: u.furnished, rent: u.rent });

/** Groups in the order their first member appears. */
export function groupUnits<T>(rows: T[], key: (r: T) => string): T[][] {
  const m = new Map<string, T[]>();
  for (const r of rows) { const k = key(r), g = m.get(k); if (g) g.push(r); else m.set(k, [r]); }
  return [...m.values()];
}

/** "Apt 1 · Bedroom 2 · 3" (a third photo of it) → "Bedroom 2". */
export const roomOf = (label: string) => label.replace(/ · \d+$/, "").replace(/^.* · /, "");

type UnitPhoto = { unitId: number | null; label: string };
/** The unit whose photos stand for its whole kind: the one with the most rooms photographed, then the oldest. */
export function photoSource<U extends { id: number }>(kind: U[], photos: UnitPhoto[]): U {
  const rooms = (u: U) => new Set(photos.filter((p) => p.unitId === u.id).map((p) => roomOf(p.label))).size;
  return kind.map((u) => ({ u, n: rooms(u) })).sort((a, b) => b.n - a.n || a.u.id - b.u.id)[0].u;
}

/**
 * The photos taken inside a home: its own, and for rooms it has none of, the ones of the same kind of unit in the
 * building. `units` are all the property's units, let ones too (often it's the let one that was photographed).
 */
export function insidePhotos<P extends UnitPhoto>(unit: Layout & { id: number }, units: (Layout & { id: number })[], photos: P[]): P[] {
  const own = photos.filter((p) => p.unitId === unit.id);
  const kind = units.filter((u) => layoutKey(u) === layoutKey(unit));
  if (kind.length < 2) return own;
  const source = photoSource(kind, photos), have = new Set(own.map((p) => roomOf(p.label)));
  return source.id === unit.id ? own : [...own, ...photos.filter((p) => p.unitId === source.id && !have.has(roomOf(p.label)))];
}

/** "Apt 1", "Apt 1 and Apt 2", "Apt 1, Apt 2 and Apt 3", then "Apt 1, Apt 2 and 6 more". */
export function unitNames(labels: string[]) {
  if (labels.length < 2) return labels[0] ?? "";
  if (labels.length > 4) return `${labels[0]}, ${labels[1]} and ${labels.length - 2} more`;
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}
