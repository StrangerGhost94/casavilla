import "server-only";
import type { Pricing } from "./service-pricing";
import type { Prisma } from "@prisma/client";
import { CASAVILLA_ONLY, db } from "@/db";
import { cardSlides, OWN_PHOTOS, photoCount, PROPERTY_CARD, UNIT_CARD } from "./card-photos";
import { groupUnits, homeKey, insidePhotos, stayKey } from "./unit-kind";
import { rotate } from "./rotate";
import { remember } from "./remember";
import { dateOnly, kampalaToday, ymd } from "./format";
import { ratingsOf, specialsOf } from "./stays";
import { distanceKm, insideFilter, searchKey, searchPlaces } from "./geo";

/**
 * Conditions matching a typed area ("Ntinda", "Kira") on anything with an address: the readable address, the estate,
 * or a canonical place whose name contains the words as whole words — so "Kira" never pulls in "Kakira".
 * Works for properties and sale listings alike (both have location, estate and place).
 */
export const areaMatch = (q: string) => remember(`place:match:${q.trim().toLowerCase()}`, 3600, () => findAreaMatch(q.trim()));
async function findAreaMatch(q: string) {
  const words = searchKey(q).split(" ").filter(Boolean);
  const hits = (await searchPlaces(q, { limit: 10 }))
    .filter((h) => h.level !== "country" && words.every((w) => [h.name, ...h.trail.map((c) => c.name)].some((n) => searchKey(n).split(" ").includes(w))));
  const paths = await db.location.findMany({ where: { id: { in: hits.map((h) => h.id) } }, select: { path: true } });
  return [
    { location: { contains: q, mode: "insensitive" as const } },
    { estate: { contains: q, mode: "insensitive" as const } },
    ...paths.map((p) => ({ place: { path: { startsWith: p.path } } })),
  ];
}

/**
 * Vacant, listed units. Area filtering always goes through the canonical location tree:
 * `in` = this place and everything inside it; free text `q` matches property names, old addresses, and
 * places whose name contains the searched words as whole words (so "Kira" never pulls in "Kakira").
 * `near` keeps only homes with a real pin within `km`, nearest first.
 */
export type ListingSort = "mix" | "new" | "price_asc" | "price_desc";

const listingInclude = {
  property: { include: { landlord: { select: { name: true } }, ...PROPERTY_CARD } },
  ...UNIT_CARD,
  leases: { where: { status: "active" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, leavingOn: true, leavingOkAt: true, leavingShown: true } },
} satisfies Prisma.UnitInclude;

/** How long a home stays on the marketplace marked "Let" after it's let; then it goes until it's free again. */
export const LET_SHOWN_DAYS = 30;
/** Homes whose tenant is moving out on an agreed day, which the office chose to show early. */
const freeSoon = () => ({ status: "active", leavingShown: true, leavingOkAt: { not: null }, leavingOn: { gte: dateOnly(kampalaToday()) } });
/** "Free from …": the day a let home comes free, when that is agreed, still ahead and may be shown. */
export const freeFrom = (l?: { leavingOn: Date | null; leavingOkAt: Date | null; leavingShown: boolean } | null) =>
  l?.leavingShown && l.leavingOkAt && l.leavingOn && ymd(l.leavingOn) >= kampalaToday() ? l.leavingOn : null;
type UnitRow = Prisma.UnitGetPayload<{ include: typeof listingInclude }>;

/**
 * Gives each card the photos of its kind of home: units like it in the building share one set (see lib/unit-kind),
 * whichever unit they were taken in, so a card isn't bare because its neighbour is the one that was photographed.
 */
async function withKindPhotos<T extends { id: number; propertyId: number; photos: { fileId: number }[]; _count: { photos: number } }>(rows: T[]): Promise<T[]> {
  const propertyId = { in: [...new Set(rows.map((r) => r.propertyId))] };
  if (!rows.length) return rows;
  const [units, photos] = await Promise.all([
    db.unit.findMany({ where: { propertyId }, select: { id: true, propertyId: true, mode: true, bedrooms: true, bathrooms: true, selfContained: true, furnished: true } }),
    db.propertyPhoto.findMany({ where: { propertyId, unitId: { not: null } }, orderBy: OWN_PHOTOS.orderBy, select: { fileId: true, unitId: true, label: true } }),
  ]);
  const byId = new Map(units.map((u) => [u.id, u]));
  return rows.map((r) => {
    const u = byId.get(r.id);
    if (!u) return r;
    const inside = insidePhotos(u, units, photos);
    return { ...r, photos: inside.slice(0, OWN_PHOTOS.take), _count: { ...r._count, photos: inside.length } };
  });
}

/** Short stays, one per kind (the oldest of each, so its address stays the same), with how many there are, their photos, special prices and stars. */
export async function stayCards<T extends { id: number; propertyId: number; photos: { fileId: number }[]; _count: { photos: number } } & Parameters<typeof stayKey>[0]>(rows: T[], limit = rows.length) {
  const specials = await specialsOf(rows.map((r) => r.id));
  const groups = groupUnits(rows.map((r) => ({ ...r, specials: specials.get(r.id)! })), stayKey).slice(0, limit);
  const shown = groups.map((g) => g.reduce((a, b) => (b.id < a.id ? b : a)));
  const [cards, stars] = await Promise.all([withKindPhotos(shown), ratingsOf(shown)]);
  return cards.map((u, i) => ({ ...u, same: groups[i].length, ...stars.get(u.id)! }));
}

/** Short stays in mixed order (lib/rotate.ts). */
export const mixStays = <T extends { id: number; propertyId: number; listedAt: Date; _count: { photos: number }; property: { photoId: number | null; verifiedAt: Date | null } }>(rows: T[]) =>
  rotate(rows, (u) => ({ id: u.id, group: u.propertyId, listedAt: u.listedAt, photos: !!u.property.photoId || u._count.photos > 0, verified: !!u.property.verifiedAt }));

/** A unit as a listing card. `same`: how many units exactly like it are on offer, itself included. */
const toListing = (u: UnitRow, same = 1) => ({
  same,
  id: u.id, label: u.label, rent: u.rent, bedrooms: u.bedrooms,
  propertyId: u.property.id, property: u.property.name, type: u.property.type, location: u.property.location,
  photoId: u.property.photoId, landlord: u.property.landlord.name, verified: !!u.property.verifiedAt,
  bathrooms: u.bathrooms, furnished: u.furnished, selfContained: u.selfContained, sizeSqm: u.sizeSqm,
  photos: photoCount(u._count, u.property._count), slides: cardSlides(u.property.photoId, u.photos, u.property.photos), video: !!u.property.videoUrl,
  freeFrom: u.status === "occupied" ? freeFrom(u.leases[0]) : null,
  letAt: u.status === "occupied" ? u.leases[0]?.createdAt ?? null : null, isNew: Date.now() - u.listedAt.getTime() < 14 * 86_400_000, listedAt: u.listedAt,
});

/** Saved long-term homes as cards, newest saves first, each marked whether it's still on offer. */
export async function unitsAsListings(ids: number[]) {
  if (!ids.length) return [];
  const rows = await withKindPhotos(await db.unit.findMany({ where: { id: { in: ids }, mode: "long" }, include: listingInclude }));
  return ids.map((i) => rows.find((r) => r.id === i)).filter((u): u is UnitRow => !!u)
    .map((u) => ({ ...toListing(u), available: u.listed && u.status === "vacant" && !u.property.archivedAt }));
}

export type HomesFilter = { /** For sort "mix": which turn (lib/rotate.ts). */ turn?: number; withLet?: boolean; q?: string; /** In any of these places. */ anyOf?: string[]; max?: number; beds?: number; limit?: number; skip?: number; in?: string; near?: { lat: number; lng: number; km: number }; furnished?: boolean; selfContained?: boolean; sort?: ListingSort; exclude?: number };

async function homesWhere(f: HomesFilter): Promise<Prisma.UnitWhereInput> {
  const or: Prisma.PropertyWhereInput[] = [];
  if (f.q) {
    or.push({ name: { contains: f.q, mode: "insensitive" } }, { street: { contains: f.q, mode: "insensitive" } });
    or.push(...(await areaMatch(f.q)));
  }
  for (const a of f.anyOf ?? []) or.push(...(await areaMatch(a)));
  const inside = await insideFilter(f.in);
  return {
      // On offer; and, where asked (the marketplace pages), homes let through the marketplace in the last
      // LET_SHOWN_DAYS days, which stay in place marked "Let" (not homes whose existing tenant joined with a code).
      OR: [
        { listed: true, status: "vacant" },
        ...(f.withLet ? [{ status: "occupied", leases: { some: { status: "active", links: { none: {} }, createdAt: { gte: new Date(Date.now() - LET_SHOWN_DAYS * 86_400_000) } } } }, { status: "occupied", leases: { some: freeSoon() } }] : []),
      ],
      mode: "long",
      rent: f.max ? { lte: f.max } : undefined,
      bedrooms: f.beds ? { gte: f.beds } : undefined,
      furnished: f.furnished || undefined,
      selfContained: f.selfContained || undefined,
      id: f.exclude ? { not: f.exclude } : undefined,
      property: {
        archivedAt: null,
        landlord: { status: "active" },
        ...(or.length ? { OR: or } : {}),
        ...(inside ? { place: inside } : {}),
        ...(f.near ? { lat: { not: null }, lng: { not: null } } : {}),
      },
  };
}

/**
 * Matching homes in order, grouped so that units exactly alike in one building ("4 × 1-bedroom") are one entry.
 * While any of them is free, the ones just let aren't shown; once all are let, one "Let" card stands for them.
 */
async function homeGroups(f: HomesFilter) {
  const rows = await db.unit.findMany({
    where: await homesWhere(f),
    select: { id: true, propertyId: true, mode: true, bedrooms: true, bathrooms: true, selfContained: true, furnished: true, rent: true, status: true, listedAt: true,
      property: { select: { lat: true, lng: true, photoId: true, verifiedAt: true } }, leases: listingInclude.leases },
    orderBy: f.sort === "price_asc" ? [{ rent: "asc" }, { id: "desc" }] : f.sort === "price_desc" ? [{ rent: "desc" }, { id: "desc" }] : [{ listedAt: "desc" }, { id: "desc" }],
  });
  const free = new Set(rows.filter((u) => u.status === "vacant").map(homeKey));
  const letOn = (u: (typeof rows)[number]) => u.leases[0]?.createdAt.getTime() ?? 0;
  const soon = (u: (typeof rows)[number]) => freeFrom(u.leases[0])?.getTime() ?? Infinity;
  const groups = groupUnits(rows.filter((u) => u.status === "vacant" || !free.has(homeKey(u))), homeKey).map((g) => {
    const vacant = g[0].status === "vacant", p = g[0].property;
    return {
      // The card links to the oldest unit on offer, so its address stays the same as others come and go.
      id: vacant ? Math.min(...g.map((u) => u.id)) : [...g].sort((a, b) => (soon(a) === soon(b) ? letOn(b) - letOn(a) : soon(a) - soon(b)))[0].id,
      same: vacant ? g.length : 0, newestId: Math.max(...g.map((u) => u.id)), listedAt: new Date(Math.max(...g.map((u) => u.listedAt.getTime()))),
      group: g[0].propertyId, photos: !!p.photoId, verified: !!p.verifiedAt, taken: !vacant,
      distance: f.near && p.lat != null && p.lng != null ? distanceKm(f.near, { lat: p.lat, lng: p.lng }) : undefined,
    };
  });
  if (f.near) return groups.filter((g) => g.distance! <= f.near!.km).sort((a, b) => a.distance! - b.distance!);
  return f.sort === "mix" ? rotate(groups, (g) => g, f.turn) : groups;
}

/** How many homes match (each unit counts), and how many cards they make (for loading the list page by page). */
export async function countHomes(f: HomesFilter) {
  const groups = await homeGroups({ ...f, withLet: true });
  return { homes: groups.reduce((n, g) => n + g.same, 0), cards: groups.length };
}

/** Homes to rent as cards, one per kind of home in a building. */
export async function listedUnits(f: HomesFilter = {}) {
  const from = f.skip ?? 0, groups = (await homeGroups(f)).slice(from, from + (f.limit ?? 60));
  const rows = await withKindPhotos(await db.unit.findMany({ where: { id: { in: groups.map((g) => g.id) } }, include: listingInclude }));
  return groups.flatMap((g) => {
    const u = rows.find((r) => r.id === g.id);
    return u ? [{ ...toListing({ ...u, listedAt: g.listedAt }, g.same), distance: g.distance, newestId: g.newestId }] : [];
  });
}

const DAY = 86_400_000;
/** A letting made through the marketplace (an accepted application), not an existing tenant joining with a code. */
const marketLetting = (since: Date) => ({ createdAt: { gte: since }, links: { none: {} }, unit: { mode: "long", property: { archivedAt: null, landlord: { status: "active" as const } } } });

/** The marketplace's pulse for the results header: new this week, let in the last 30 days. */
export const marketPulse = () => remember("pulse", 300, async () => {
  const [newThisWeek, letLastMonth] = await Promise.all([
    db.unit.count({ where: { listed: true, status: "vacant", mode: "long", listedAt: { gte: new Date(Date.now() - 7 * DAY) }, property: { archivedAt: null, landlord: { status: "active" } } } }),
    db.lease.count({ where: marketLetting(new Date(Date.now() - 30 * DAY)) }),
  ]);
  return { newThisWeek, letLastMonth };
});

/** Approved providers; with `inId`, only those whose service areas overlap that place (cover it, or work inside it). */
export async function activeProviders(category?: string, inId?: string) {
  const sel = inId ? await db.location.findUnique({ where: { id: inId }, select: { path: true } }) : null;
  const list = await db.user.findMany({
    where: {
      role: "provider", status: "active", services: { some: { active: true, category: category && !CASAVILLA_ONLY.includes(category) ? category : { notIn: CASAVILLA_ONLY } } },
      ...(sel ? { serviceAreas: { some: { location: { OR: [{ path: { startsWith: sel.path } }, { id: { in: sel.path.split("/").filter(Boolean) } }] } } } } : {}),
    },
    include: { services: { where: { active: true, category: { notIn: CASAVILLA_ONLY } } }, serviceAreas: { include: { location: { select: { name: true } } } } },
    orderBy: { id: "asc" }, take: 300,
  });
  // Track record: finished jobs and their average star rating.
  const stats = list.length ? await db.job.groupBy({ by: ["providerId"], where: { providerId: { in: list.map((p) => p.id) }, status: "done" }, _count: { _all: true, rating: true }, _avg: { rating: true } }) : [];
  return list.map((p) => {
    const prices = p.services.map((s) => s.priceFrom).filter((n): n is number => n != null);
    const st = stats.find((x) => x.providerId === p.id);
    return {
      id: p.id, name: p.businessName || p.name, area: p.serviceAreas.length ? p.serviceAreas.map((a) => a.location.name).join(", ") : p.area, bio: p.bio,
      categories: new Set(p.services.map((s) => s.category)),
      services: p.services.map((s) => ({ id: s.id, category: s.category, pricing: s.pricing as Pricing | null })),
      from: prices.length ? Math.min(...prices) : null,
      jobsDone: st?._count._all ?? 0, ratings: st?._count.rating ?? 0, rating: st?._avg.rating ?? null,
    };
  });
}

export async function shopProducts(providerId?: number) {
  const rows = await db.product.findMany({
    // House plans are CasaVilla's own now (/build/plans), not sold by shops.
    where: { active: true, provider: { status: "active" }, OR: [{ category: null }, { category: { not: "House plans" } }], ...(providerId ? { providerId } : {}) },
    include: { provider: { select: { id: true, name: true, businessName: true } } },
    orderBy: { id: "desc" }, take: 300,
  });
  return rows.map((p) => ({
    id: p.id, name: p.name, description: p.description, price: p.price, stock: p.stock, photoId: p.photoId, category: p.category,
    providerId: p.provider.id, seller: p.provider.businessName, sellerName: p.provider.name,
  }));
}

/** An agent's short-stay property with units that can't be listed until CasaVilla visits and verifies it. */
/** Homes to visit and verify: on offer, or an agent's waiting to be, and not from a suspended account. The dashboard and the list both use it. */
export const toVerify = (): Prisma.PropertyWhereInput => ({ archivedAt: null, verifiedAt: null, landlord: { status: { not: "suspended" } }, OR: [{ units: { some: { listed: true, status: "vacant" } } }, AGENT_WAITING] });
/** Homes on offer whose page has no photo at all. Agents photograph their own places, so theirs aren't counted. */
export const noPhotos = (): Prisma.PropertyWhereInput => ({ archivedAt: null, photoId: null, photos: { none: {} }, landlord: { status: "active", role: { not: "agent" } }, units: { some: { listed: true, status: "vacant" } } });
export const AGENT_WAITING = { landlord: { role: "agent" as const }, units: { some: {} } };
