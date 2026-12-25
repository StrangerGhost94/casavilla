import { NextResponse } from "next/server";
import { db } from "@/db";
import { ugx } from "@/lib/format";
import { homeTitle } from "@/lib/listing-text";
import { RECENT } from "@/lib/recent-homes";
import { rentHref, saleHref, stayHref } from "@/lib/seo";
import { fullUsd } from "@/lib/sales";

export const dynamic = "force-dynamic";

/** Small cards for the homes a phone looked at lately: only those still on offer to the public, in the order asked for. */
export async function GET(req: Request) {
  const keys = (new URL(req.url).searchParams.get("homes") ?? "").split(",").filter((k) => RECENT.test(k)).slice(0, 8);
  const ids = (kind: string) => keys.filter((k) => k.startsWith(kind)).map((k) => Number(k.split("-")[1])).filter((n) => n < 2 ** 31);
  const property = { select: { name: true, type: true, location: true, photoId: true } };
  const onOffer = { listed: true, property: { archivedAt: null, landlord: { status: "active" as const } } };
  const [rent, stay, sale] = await Promise.all([
    ids("rent").length ? db.unit.findMany({ where: { id: { in: ids("rent") }, mode: "long", status: "vacant", ...onOffer }, select: { id: true, rent: true, bedrooms: true, property } }) : [],
    ids("stay").length ? db.unit.findMany({ where: { id: { in: ids("stay") }, mode: "short", nightlyRate: { not: null }, ...onOffer }, select: { id: true, label: true, nightlyRate: true, property } }) : [],
    ids("sale").length ? db.saleListing.findMany({ where: { id: { in: ids("sale") }, status: { in: ["active", "under_offer"] } }, select: { id: true, title: true, price: true, usdPrice: true, location: true, photos: { orderBy: [{ isCover: "desc" }, { sort: "asc" }], take: 1, select: { fileId: true } } } }) : [],
  ]);
  const cards = [
    ...rent.map((u) => ({ k: `rent-${u.id}`, href: rentHref({ id: u.id, bedrooms: u.bedrooms, type: u.property.type, location: u.property.location }), price: `${ugx(u.rent)} / month`, title: homeTitle(u.bedrooms, u.property.type), where: u.property.location, photoId: u.property.photoId })),
    ...stay.map((u) => ({ k: `stay-${u.id}`, href: stayHref(u), price: `${ugx(u.nightlyRate)} / night`, title: u.property.name, where: u.property.location, photoId: u.property.photoId })),
    ...sale.map((l) => ({ k: `sale-${l.id}`, href: saleHref(l), price: l.usdPrice ? fullUsd(l.usdPrice) : ugx(l.price), title: l.title, where: l.location, photoId: l.photos[0]?.fileId ?? null })),
  ];
  return NextResponse.json(keys.map((k) => cards.find((c) => c.k === k)).filter(Boolean), { headers: { "Cache-Control": "no-store" } });
}
