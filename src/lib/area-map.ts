import "server-only";
import { db } from "@/db";
import { homeNoun } from "./listing-text";
import { remember } from "./remember";
import { areaOf, areaParts, areaSlug, AROUND_KAMPALA, plainPlace, POPULAR_AREAS, type SeoKind, worthListing } from "./seo";
import { groupUnits, homeKey, layoutKey } from "./unit-kind";

export type AreaRow = {
  name: string;
  /** How many listings (cards) of each kind are on offer there now. */
  count: Record<SeoKind, number>;
  /** Homes to rent by bedrooms (0 = studio). */
  beds: Record<number, number>;
  latest: Partial<Record<SeoKind, Date>>;
};
type Row = { kind: SeoKind; location: string; path: string | null; beds: number | null; at: Date };

const place = { select: { path: true } } as const;
const LIVE = { archivedAt: null, landlord: { status: "active" as const } };

/**
 * Every area with something on offer, and how much. One look at all listings, so links, the sitemap and "Homes by area"
 * agree, and nothing links to an empty page. Kept for 15 minutes; after that the old answer shows while a new one loads.
 */
export const areaMap = () => remember("seo:areas", 900, loadAreas, 86_400);

export async function loadAreas(): Promise<AreaRow[]> {
  const unit = { id: true, propertyId: true, mode: true, bedrooms: true, bathrooms: true, selfContained: true, furnished: true, listedAt: true } as const;
  const [homes, stays, sales] = await Promise.all([
    db.unit.findMany({ where: { mode: "long", listed: true, status: "vacant", property: LIVE }, select: { ...unit, rent: true, property: { select: { type: true, location: true, place } } } }),
    db.unit.findMany({ where: { mode: "short", listed: true, nightlyRate: { not: null }, property: LIVE }, select: { ...unit, nightlyRate: true, property: { select: { location: true, place } } } }),
    db.saleListing.findMany({ where: { status: { in: ["active", "under_offer"] }, kind: { in: ["land", "farm", "house", "apartment"] } }, select: { kind: true, location: true, updatedAt: true, place } }),
  ]);
  const rows: Row[] = [
    ...groupUnits(homes, homeKey).map(([u]) => ({ kind: "houses-for-rent" as const, location: u.property.location, path: u.property.place?.path ?? null, beds: ["office", "shop space"].includes(homeNoun(u.property.type)) ? null : u.bedrooms, at: u.listedAt })),
    ...groupUnits(stays, (u) => `${layoutKey(u)}|${u.nightlyRate}`).map(([u]) => ({ kind: "short-stays" as const, location: u.property.location, path: u.property.place?.path ?? null, beds: null, at: u.listedAt })),
    ...sales.map((l) => ({ kind: (["land", "farm"].includes(l.kind) ? "land-for-sale" : "houses-for-sale") as SeoKind, location: l.location, path: l.place?.path ?? null, beds: null, at: l.updatedAt })),
  ];
  const ids = [...new Set(rows.flatMap((r) => r.path?.split("/").filter(Boolean) ?? []))];
  const names = new Map((await db.location.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((l) => [l.id, plainPlace(l.name)]));
  const within = rows.map((r) => new Set([...areaParts(r.location), ...(r.path?.split("/").map((i) => names.get(i) ?? "") ?? [])].filter(Boolean).map(areaSlug)));

  const areas = new Map([...POPULAR_AREAS, ...rows.map((r) => areaOf(r.location))].map((a) => [areaSlug(a), a]));
  return [...areas].map(([slug, name]) => {
    const row: AreaRow = { name, count: { "houses-for-rent": 0, "short-stays": 0, "land-for-sale": 0, "houses-for-sale": 0 }, beds: {}, latest: {} };
    const slugs = name === "Kampala" ? AROUND_KAMPALA.map(areaSlug) : [slug];
    rows.forEach((r, i) => {
      if (!slugs.some((s) => within[i].has(s))) return;
      row.count[r.kind]++;
      if (r.beds != null) row.beds[r.beds] = (row.beds[r.beds] ?? 0) + 1;
      if (!row.latest[r.kind] || row.latest[r.kind]! < r.at) row.latest[r.kind] = r.at;
    });
    return row;
  }).filter((r) => Object.values(r.count).some(Boolean)).sort((a, b) => total(b) - total(a) || a.name.localeCompare(b.name));
}
const total = (r: AreaRow) => Object.values(r.count).reduce((a, b) => a + b, 0);

/** For links on pages: if the database is briefly away, a page loses a few links rather than failing. */
export const areasFor = async (kind: SeoKind) => (await areaMap().catch(() => [])).filter((a) => worthListing(a.name, a.count[kind]));
