import type { Prisma, SaleListing } from "@prisma/client";

/** Other listings that may be the same plot or house: same area and kind, and the same estate or plot, or a close price. */
export const twins = (l: SaleListing): Prisma.SaleListingWhereInput => ({
  id: { not: l.id }, kind: l.kind, status: { in: ["pending", "active", "under_offer", "rejected"] }, ...(l.locationId ? { locationId: l.locationId } : { location: l.location }),
  OR: [...(l.plot ? [{ plot: { equals: l.plot, mode: "insensitive" as const } }] : []), ...(l.estate ? [{ estate: { equals: l.estate, mode: "insensitive" as const } }] : []), { price: { gte: l.price * 0.9, lte: l.price * 1.1 } }],
});

/** Waiting for the office: held listings, and anything unpublished that isn't an agent's own to publish. */
export const FOR_OFFICE: Prisma.SaleListingWhereInput = { status: "pending", OR: [{ held: true }, { owner: { role: { not: "agent" } } }] };
