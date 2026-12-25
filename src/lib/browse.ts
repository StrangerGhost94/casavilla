import "server-only";
import { db } from "@/db";
import { OWN_PHOTOS } from "./card-photos";
import { rotate, turnFrom } from "./rotate";
import type { Prisma } from "@prisma/client";
import { trailFor, insideFilter } from "./geo";
import { inUganda } from "./geo-core";
import { SALE_KINDS } from "./sales";
import type { HomesFilter, ListingSort } from "./queries";

/** Cards per page on the public lists; the next page loads as you scroll. */
export const PAGE = 24;
type SP = Record<string, string | undefined>;

/** The homes-to-rent filters from the address bar, read the same way for the page and for each next page. */
export async function homesFilter(sp: SP): Promise<HomesFilter & { km: number; areaOk: boolean }> {
  const lat = Number(sp.lat), lng = Number(sp.lng), km = Math.min(50, Math.max(1, Number(sp.km) || 5));
  const near = Number.isFinite(lat) && Number.isFinite(lng) && sp.lat && sp.lng && inUganda(lat, lng) ? { lat, lng, km } : undefined;
  const area = await trailFor(sp.in);
  const sort = (["new", "price_asc", "price_desc"].includes(sp.sort ?? "") ? sp.sort : "mix") as ListingSort;
  return {
    q: sp.q, max: Number(sp.max) || undefined, beds: Number(sp.beds) || undefined, in: area.length ? sp.in : undefined, near,
    furnished: sp.furnished === "1", selfContained: sp.sc === "1", sort, turn: turnFrom(sp.turn), km, areaOk: area.length > 0,
  };
}

/** The for-sale filters from the address bar. */
export async function saleQuery(sp: SP) {
  const kind = (SALE_KINDS as readonly string[]).includes(sp.kind ?? "") ? sp.kind : undefined;
  const inside = sp.in ? await insideFilter(sp.in) : null;
  const max = Number(sp.max) || undefined;
  const q = sp.q?.trim();
  const where: Prisma.SaleListingWhereInput = {
    status: { in: ["active", "under_offer"] },
    ...(kind ? { kind } : {}),
    ...(max ? { price: { lte: max } } : {}),
    ...(sp.titled ? { titleStatus: "titled" } : {}),
    ...(inside ? { place: inside } : {}),
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { location: { contains: q, mode: "insensitive" } }, { estate: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const orderBy: Prisma.SaleListingOrderByWithRelationInput[] =
    // No sort chosen: this order is only for the count and the first look; saleCards() mixes it.
    sp.sort === "low" ? [{ price: "asc" }, { id: "desc" }] : sp.sort === "high" ? [{ price: "desc" }, { id: "desc" }] : [{ status: "asc" }, { publishedAt: "desc" }, { id: "desc" }];
  return { where, orderBy, kind, max, q };
}

/** One page of cards for sale, in the chosen order (mixed when none is chosen). */
export async function saleCards({ where, orderBy }: { where: Prisma.SaleListingWhereInput; orderBy: Prisma.SaleListingOrderByWithRelationInput[] }, sp: SP, page = 0) {
  const include = { photos: OWN_PHOTOS, _count: { select: { photos: true } } } as const;
  if (sp.sort) return db.saleListing.findMany({ where, orderBy, skip: page * PAGE, take: PAGE, include });
  const all = await db.saleListing.findMany({ where, select: SALE_CHANCE });
  const ids = mixSales(all, turnFrom(sp.turn)).slice(page * PAGE, (page + 1) * PAGE).map((l) => l.id);
  const rows = new Map((await db.saleListing.findMany({ where: { id: { in: ids } }, include })).map((l) => [l.id, l]));
  return ids.flatMap((id) => rows.get(id) ?? []);
}
export const SALE_CHANCE = { id: true, status: true, publishedAt: true, _count: { select: { photos: true } } } as const;
/** Sales in mixed order. */
export const mixSales = <T extends { id: number; status: string; publishedAt: Date | null; _count: { photos: number } }>(rows: T[], turn?: number) =>
  rotate(rows, (l) => ({ id: l.id, listedAt: l.publishedAt, photos: l._count.photos > 0, taken: l.status !== "active" }), turn);
