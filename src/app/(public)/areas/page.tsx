import Link from "next/link";
import { InfoPage, TalkToUs } from "@/components/InfoPage";
import { JsonLd } from "@/components/JsonLd";
import { areaMap } from "@/lib/area-map";
import { areaHref, bedsSlug, breadcrumbLd, SEO_KINDS, type SeoKind, worthListing } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Homes, Land & Short Stays by Area in Uganda",
  description: "Every area where CasaVilla has houses and apartments for rent, short stays, land or houses for sale right now, with how many are on offer in each.",
  alternates: { canonical: "/areas" },
};

/** The map of the marketplace in words: each area once, with a link for each kind of listing it has. */
export default async function AreasPage() {
  const kinds = Object.keys(SEO_KINDS) as SeoKind[];
  const areas = (await areaMap()).map((a) => ({
    name: a.name,
    links: [
      ...kinds.filter((k) => worthListing(a.name, a.count[k])).map((k) => ({ href: areaHref(k, a.name), label: `${SEO_KINDS[k].short} in ${a.name}`, n: a.count[k] })),
      ...Object.entries(a.beds).filter(([b, n]) => Number(b) <= 5 && worthListing(a.name, n, Number(b))).map(([b, n]) => ({ href: areaHref("houses-for-rent", a.name, Number(b)), label: `${bedsSlug(Number(b)).replace("studio", "Studio")} homes in ${a.name}`, n })),
    ],
  })).filter((a) => a.links.length);
  return (
    <InfoPage title="Browse by area" intro="Every area with something on offer today." crumb="Areas">
      <JsonLd data={breadcrumbLd([["Home", "/"], ["Areas", "/areas"]])} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {areas.map((a) => (
          <section key={a.name} className="card">
            <h2 className="font-semibold text-brand-950">{a.name}</h2>
            <ul className="mt-2 space-y-1.5 text-sm">{a.links.map((l) => <li key={l.href} className="flex justify-between gap-3"><Link href={l.href} className="link">{l.label}</Link><span className="text-stone-500">{l.n}</span></li>)}</ul>
          </section>
        ))}
      </div>
      {!areas.length && <p className="text-sm text-stone-600">Nothing is on offer right now. <Link href="/listings" className="link">Turn on an alert</Link> to hear first.</p>}
      <TalkToUs text="Looking somewhere else? Tell us where." />
    </InfoPage>
  );
}
