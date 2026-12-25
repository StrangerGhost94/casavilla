import Link from "next/link";
import { areaMap, areasFor } from "@/lib/area-map";
import { areaHref, areaOf, SEO_KINDS, type SeoKind, worthListing } from "@/lib/seo";

/** The end of a results page: the same kind of listing, area by area. Only areas that have some. */
export async function BrowseAreas({ kinds }: { kinds: SeoKind[] }) {
  const groups = (await Promise.all(kinds.map(async (kind) => ({ kind, areas: await areasFor(kind) })))).filter((g) => g.areas.length);
  if (!groups.length) return null;
  return (
    <section className="mt-10 space-y-5">
      {groups.map(({ kind, areas }) => (
        <div key={kind}>
          <h2 className="h2">{SEO_KINDS[kind].short} by area</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {areas.slice(0, 30).map((a) => <Link key={a.name} href={areaHref(kind, a.name)} className="chip">{SEO_KINDS[kind].short} in {a.name}</Link>)}
            <Link href="/areas" className="chip">All areas</Link>
          </div>
        </div>
      ))}
    </section>
  );
}

/** On a listing: the pages for its area, and homes of the same size there. */
export async function MoreInArea({ location, beds }: { location: string; beds?: number }) {
  const area = areaOf(location), row = (await areaMap().catch(() => [])).find((a) => a.name === area);
  if (!row) return null;
  const links = [
    ...(beds != null && worthListing(area, row.beds[beds] ?? 0, beds) ? [[areaHref("houses-for-rent", area, beds), `${beds ? `${beds}-bedroom homes` : "Studios"} for rent in ${area}`]] : []),
    ...(Object.keys(SEO_KINDS) as SeoKind[]).filter((k) => worthListing(area, row.count[k])).map((k) => [areaHref(k, area), `${SEO_KINDS[k].short} in ${area}`]),
  ];
  if (!links.length) return null;
  return (
    <nav aria-label={`More in ${area}`} className="mt-6">
      <h2 className="h2">More in {area}</h2>
      <div className="mt-2 flex flex-wrap gap-2">{links.map(([href, l]) => <Link key={href} href={href} className="chip py-2">{l}</Link>)}</div>
    </nav>
  );
}
