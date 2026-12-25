import { db } from "@/db";
import { PhotoStrip } from "./MovingPhotos";
import { PhotoAlbum, PhotoZoom } from "./PhotoViewer";
import { insidePhotos, roomOf } from "@/lib/unit-kind";
import { fileSrcSet, fileUrl } from "@/lib/file-url";
import { Photo } from "./ui";

export function Features({ u }: { u: { bathrooms: number; selfContained: boolean; furnished: boolean; sizeSqm: number | null; amenities: string[] } }) {
  const items = [`${u.bathrooms} bathroom${u.bathrooms === 1 ? "" : "s"}`, u.selfContained ? "Self-contained" : null, u.furnished ? "Furnished" : "Unfurnished", u.sizeSqm ? `${u.sizeSqm} m²` : null, ...u.amenities].filter(Boolean) as string[];
  return (
    <section className="mt-6">
      <h2 className="h2">Features</h2>
      <div className="mt-2 flex flex-wrap gap-1.5">{items.map((i) => <span key={i} className="pill bg-white text-stone-700 ring-1 ring-stone-200">{i}</span>)}</div>
    </section>
  );
}

type MosaicPhoto = { id: number; fileId: number; label: string };

/** Property photos (shared, and the inside of this kind of unit), cover first, as a mosaic / swipe strip. */
export async function ListingPhotos({ propertyId, unitId, coverId, alt, overlay }: { propertyId: number; unitId?: number; coverId: number | null; alt: string; overlay?: React.ReactNode }) {
  const [all, units] = await Promise.all([
    db.propertyPhoto.findMany({ where: { propertyId }, orderBy: [{ isCover: "desc" }, { sort: "asc" }], select: { id: true, fileId: true, label: true, unitId: true } }),
    db.unit.findMany({ where: { propertyId }, select: { id: true, propertyId: true, mode: true, bedrooms: true, bathrooms: true, selfContained: true, furnished: true } }),
  ]);
  const unit = units.find((u) => u.id === unitId);
  const show = new Set([...all.filter((p) => p.unitId === null), ...(unit ? insidePhotos(unit, units, all) : [])]);
  // Room names only: "Apt 1 · Kitchen" would be confusing on Apt 3, which is the same inside.
  const photos = all.filter((p) => show.has(p)).map((p) => ({ ...p, label: p.unitId ? roomOf(p.label) : p.label }));
  return <PhotoMosaic photos={photos.length ? photos : coverId ? [{ id: 0, fileId: coverId, label: alt }] : []} alt={alt} overlay={overlay} />;
}

/**
 * A listing's hero: on phones a full-width swipe strip with a photo counter, on wider screens a mosaic
 * (one big photo and up to four small). The big photo moves on by itself, on wide screens through the ones the
 * mosaic has no room for; `still` keeps drawings in place. Every photo opens full screen. No photos: the placeholder.
 */
export function PhotoMosaic({ photos: list, alt, overlay, still = false }: { photos: MosaicPhoto[]; alt: string; overlay?: React.ReactNode; still?: boolean }) {
  if (!list.length) return <div className="relative"><Photo id={null} alt={alt} className="h-72 w-full md:h-96 md:rounded-3xl" />{overlay}</div>;
  const shown = list.length >= 5 ? 5 : list.length >= 3 ? 3 : 1;
  const big = list.map((p, i) => ({ p, i })).filter(({ i }) => i === 0 || i >= shown);
  const img = (p: MosaicPhoto, sizes: string, eager: boolean) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={fileUrl(p.fileId, 1024)} srcSet={fileSrcSet(p.fileId, [320, 640, 1024, 1600])} sizes={sizes} alt={p.label} loading={eager ? "eager" : "lazy"} decoding="async" className="h-full w-full object-cover transition duration-300 hover:scale-[1.02]" />
  );
  return (
    <PhotoAlbum photos={list.map((p) => ({ src: fileUrl(p.fileId, 1600), alt: p.label }))}>
    <div className="relative">
      {/* Phones: swipe */}
      <PhotoStrip count={list.length} still={still} className="md:hidden">
        {list.map((p, i) => (
          <PhotoZoom key={p.id || i} index={i} src={fileUrl(p.fileId, 1600)} alt={p.label} className="relative h-72 w-full shrink-0 snap-center overflow-hidden bg-stone-200">
            {img(p, "100vw", i === 0)}
            {list.length > 1 && <span className="absolute bottom-9 right-3 rounded-full bg-black/55 px-2 py-0.5 text-[12px] font-semibold text-white">{i + 1} / {list.length}</span>}
          </PhotoZoom>
        ))}
      </PhotoStrip>
      {/* Wider screens: mosaic */}
      <div className={`hidden gap-2 overflow-hidden rounded-3xl md:grid ${shown === 5 ? "h-[26rem] grid-cols-4 grid-rows-2" : shown === 3 ? "h-[24rem] grid-cols-3 grid-rows-2" : "h-96 grid-cols-1"}`}>
        <PhotoStrip count={big.length} still={still} className={`min-w-0 ${shown > 1 ? "col-span-2 row-span-2" : ""}`}>
          {big.map(({ p, i }) => (
            <PhotoZoom key={p.id || i} index={i} src={fileUrl(p.fileId, 1600)} alt={p.label} className="relative h-full w-full shrink-0 snap-center overflow-hidden bg-stone-200">
              {img(p, "(min-width: 1024px) 50vw, 66vw", i === 0)}
            </PhotoZoom>
          ))}
        </PhotoStrip>
        {list.slice(1, shown).map((p, n) => { const i = n + 1; return (
          <PhotoZoom key={p.id || i} index={i} src={fileUrl(p.fileId, 1600)} alt={p.label} className="relative overflow-hidden bg-stone-200">
            {img(p, "25vw", true)}
            {i === shown - 1 && list.length > shown && <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-sm font-semibold text-white">+{list.length - shown} more</span>}
          </PhotoZoom>
        ); })}
      </div>
      {overlay}
    </div>
    </PhotoAlbum>
  );
}
