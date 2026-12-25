import "server-only";
import type { Prisma } from "@prisma/client";
import { OWN_PHOTOS, PROPERTY_CARD, UNIT_CARD } from "@/lib/card-photos";
import { db } from "@/db";
import { areaMatch, listedUnits, mixStays, stayCards } from "./queries";
import { mixSales } from "./browse";
import { AROUND_KAMPALA } from "./seo";

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

/** Kampala means the city and the districts around it. */
const matchArea = async (area: string) => (await Promise.all((area === "Kampala" ? AROUND_KAMPALA : [area]).map(areaMatch))).flat();

export async function rentIn(area: string, limit = 60) {
  return listedUnits({ ...(area === "Kampala" ? { anyOf: AROUND_KAMPALA } : { q: area }), limit, withLet: true, sort: "mix" });
}

export async function staysIn(area: string, limit = 60) {
  const where = { OR: await matchArea(area) };
  return mixStays(await stayCards(await db.unit.findMany({
    where: { mode: "short", listed: true, nightlyRate: { not: null }, property: { archivedAt: null, landlord: { status: "active" }, ...where } },
    include: { ...UNIT_CARD, property: { include: PROPERTY_CARD } }, orderBy: { nightlyRate: "asc" }, take: 500,
  }))).slice(0, limit);
}

export async function salesIn(area: string, saleKind: string | null, limit = 60) {
  const where = { OR: (await matchArea(area)) as Prisma.SaleListingWhereInput[] };
  const kinds = saleKind === "land" ? ["land", "farm"] : saleKind === "house" ? ["house", "apartment"] : undefined;
  return mixSales(await db.saleListing.findMany({
    where: { status: { in: ["active", "under_offer"] }, ...(kinds ? { kind: { in: kinds } } : {}), ...where },
    include: { photos: OWN_PHOTOS, _count: { select: { photos: true } } }, orderBy: [{ status: "asc" }, { publishedAt: "desc" }], take: 500,
  })).slice(0, limit);
}

/** The numbers an area page states: typical rent per bedroom count, cheapest night, lowest price. */
export function rentFacts(cards: { rent: number; bedrooms: number; same: number }[]) {
  const rows = cards.flatMap((c) => Array<typeof c>(c.same).fill(c)); // every free unit counts, let ones don't
  const byBeds = new Map<number, number[]>();
  for (const r of rows) byBeds.set(Math.min(r.bedrooms, 4), [...(byBeds.get(Math.min(r.bedrooms, 4)) ?? []), r.rent]);
  return {
    count: rows.length,
    from: rows.length ? Math.min(...rows.map((r) => r.rent)) : 0,
    typical: median(rows.map((r) => r.rent)),
    byBeds: [...byBeds].sort((a, b) => a[0] - b[0]).map(([beds, rents]) => ({ beds, typical: median(rents), count: rents.length })),
  };
}
