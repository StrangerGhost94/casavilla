import Link from "next/link";
import { InfoPage, TalkToUs } from "@/components/InfoPage";
import { JsonLd } from "@/components/JsonLd";
import { GUIDES } from "@/lib/guides";
import { abs, breadcrumbLd } from "@/lib/seo";

export const metadata = {
  title: "Renting, Buying Land & Building in Uganda: Plain Guides",
  description: "Plain-language guides to renting a home, tenant and landlord rules, buying land, title searches and building permits in Uganda, with links to the law itself.",
  alternates: { canonical: "/guides" },
};

export default function GuidesPage() {
  return (
    <InfoPage title="Guides" intro="Renting, buying land and building in Uganda, in plain words." crumb="Guides">
      <JsonLd data={[breadcrumbLd([["Home", "/"], ["Guides", "/guides"]]), { "@context": "https://schema.org", "@type": "ItemList", itemListElement: GUIDES.map((g, i) => ({ "@type": "ListItem", position: i + 1, url: abs(`/guides/${g.slug}`), name: g.title })) }]} />
      <div className="space-y-3">
        {GUIDES.map((g) => (
          <Link key={g.slug} href={`/guides/${g.slug}`} className="card block hover:bg-stone-50">
            <h2 className="font-semibold text-brand-950">{g.title}</h2>
            <p className="mt-1 text-sm text-stone-600">{g.intro}</p>
          </Link>
        ))}
      </div>
      <TalkToUs />
    </InfoPage>
  );
}
