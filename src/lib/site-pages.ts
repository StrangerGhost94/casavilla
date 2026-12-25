import "server-only";
import { CASAVILLA_ONLY, db } from "@/db";
import { areaMap } from "./area-map";
import { fileUrl } from "./file-url";
import { GUIDES } from "./guides";
import { abs, areaHref, planHref, providerHref, rentHref, saleHref, SEO_KINDS, stayHref, type SeoKind, worthListing } from "./seo";
import { groupUnits, homeKey, stayKey } from "./unit-kind";

export type SitePage = { url: string; priority: number; changeFrequency: "hourly" | "daily" | "weekly" | "monthly"; lastModified?: Date; images?: string[] };

const KIND = { id: true, propertyId: true, mode: true, bedrooms: true, bathrooms: true, selfContained: true, furnished: true } as const;
const LIVE = { archivedAt: null, landlord: { status: "active" as const } };

/**
 * Every public page worth finding: the marketplace, each listing and provider, guides, and area pages that have listings.
 * An error is passed on, never turned into an empty list: Google would take the missing pages as gone.
 */
export async function sitePages(): Promise<SitePage[]> {
  const [units, stays, sales, providers, plans, areas] = await Promise.all([
    db.unit.findMany({ where: { mode: "long", listed: true, status: "vacant", property: LIVE }, orderBy: { id: "asc" }, select: { ...KIND, rent: true, listedAt: true, property: { select: { type: true, location: true, photoId: true } } } }),
    db.unit.findMany({ where: { mode: "short", listed: true, nightlyRate: { not: null }, property: LIVE }, orderBy: { id: "asc" }, select: { ...KIND, nightlyRate: true, weekendRate: true, weeklyPct: true, monthlyPct: true, cancelPolicy: true, cleaningFee: true, maxGuests: true, minNights: true, label: true, listedAt: true, property: { select: { name: true, location: true, photoId: true } } } }),
    db.saleListing.findMany({ where: { status: { in: ["active", "under_offer"] } }, select: { id: true, title: true, updatedAt: true, photos: { select: { fileId: true }, take: 1, orderBy: { id: "asc" } } } }),
    db.user.findMany({ where: { role: "provider", status: "active", services: { some: { active: true, category: { notIn: CASAVILLA_ONLY } } } }, select: { id: true, name: true, businessName: true } }),
    db.housePlan.findMany({ where: { published: true }, select: { id: true, title: true, updatedAt: true } }),
    areaMap(),
  ]);
  const page = (path: string, priority: number, changeFrequency: SitePage["changeFrequency"], lastModified?: Date, photo?: number | null): SitePage =>
    ({ url: abs(path), priority, changeFrequency, ...(lastModified ? { lastModified } : {}), ...(photo ? { images: [abs(fileUrl(photo, 1024))] } : {}) });
  const newest = (dates: Date[]) => (dates.length ? new Date(Math.max(...dates.map(Number))) : undefined);

  const areaPages = areas.flatMap((a) => [
    ...(Object.keys(SEO_KINDS) as SeoKind[]).filter((k) => worthListing(a.name, a.count[k])).map((k) => page(areaHref(k, a.name), 0.8, "daily", a.latest[k])),
    ...Object.entries(a.beds).filter(([b, n]) => Number(b) <= 5 && worthListing(a.name, n, Number(b))).map(([b]) => page(areaHref("houses-for-rent", a.name, Number(b)), 0.7, "daily", a.latest["houses-for-rent"])),
  ]);

  return [
    page("/", 1, "daily", newest([...units.map((u) => u.listedAt), ...stays.map((u) => u.listedAt), ...sales.map((l) => l.updatedAt)])),
    page("/listings", 0.9, "hourly", newest(units.map((u) => u.listedAt))), page("/stays", 0.8, "daily", newest(stays.map((u) => u.listedAt))), page("/sale", 0.8, "daily", newest(sales.map((l) => l.updatedAt))),
    page("/areas", 0.7, "daily"), page("/guides", 0.7, "monthly"),
    page("/build", 0.8, "weekly"), page("/build/plans", 0.7, "weekly"), page("/build/start", 0.5, "monthly"),
    page("/services", 0.7, "weekly"), page("/shop", 0.6, "weekly"), page("/list", 0.6, "monthly"),
    page("/about", 0.5, "monthly"), page("/how-it-works", 0.5, "monthly"), page("/contact", 0.5, "monthly"), page("/get-app", 0.5, "monthly"),
    ...GUIDES.map((g) => page(`/guides/${g.slug}`, 0.7, "monthly", new Date(`${g.checked}T00:00:00Z`))),
    ...areaPages,
    // One address per kind of home, the one its card opens; units exactly like it point there too.
    ...groupUnits(units, homeKey).map(([u]) => page(rentHref({ id: u.id, bedrooms: u.bedrooms, type: u.property.type, location: u.property.location }), 0.7, "weekly", u.listedAt, u.property.photoId)),
    ...groupUnits(stays, stayKey).map(([u]) => page(stayHref(u), 0.6, "weekly", u.listedAt, u.property.photoId)),
    ...sales.map((l) => page(saleHref(l), 0.7, "weekly", l.updatedAt, l.photos[0]?.fileId)),
    ...plans.map((p) => page(planHref(p), 0.6, "monthly", p.updatedAt)),
    ...providers.map((p) => page(providerHref({ id: p.id, name: p.businessName || p.name }), 0.5, "monthly")),
  ];
}
