// The few photos a marketplace card moves through: its cover, the unit's own photos, then the property's shared ones.
const order = [{ isCover: "desc" as const }, { sort: "asc" as const }];
/** For `property: { include: { photos: SHARED_PHOTOS } }`: never another unit's photos. */
export const SHARED_PHOTOS = { where: { unitId: null }, orderBy: order, take: 5, select: { fileId: true } };
/** For a unit's (or a sale listing's) own photos. */
export const OWN_PHOTOS = { orderBy: order, take: 5, select: { fileId: true } };

/** What a card needs from its unit and its property: the photos to move through, and how many there are of this home. */
export const UNIT_CARD = { photos: OWN_PHOTOS, _count: { select: { photos: true as const } } };
export const PROPERTY_CARD = { photos: SHARED_PHOTOS, _count: { select: { photos: { where: { unitId: null } } } } };
/** Photos of this home: its own and the property's shared ones, not other units'. */
export const photoCount = (own?: { photos: number }, shared?: { photos: number }) => (own?.photos ?? 0) + (shared?.photos ?? 0);

type P = { fileId: number }[];
/** The cover first, no photo twice, five at most (each one is a download on a phone). Nothing to move without a cover. */
export function cardSlides(cover: number | null, ...lists: (P | undefined)[]): number[] {
  if (!cover) return [];
  return [...new Set([cover, ...lists.flatMap((l) => l ?? []).map((p) => p.fileId)])].slice(0, 5);
}
