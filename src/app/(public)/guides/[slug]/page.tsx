import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GuideLinks } from "@/components/GuideLinks";
import { InfoPage, Section, TalkToUs } from "@/components/InfoPage";
import { JsonLd } from "@/components/JsonLd";
import { GUIDES } from "@/lib/guides";
import { abs, breadcrumbLd, ORG_ID } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };
const find = async (p: Props["params"]) => { const { slug } = await p; return GUIDES.find((g) => g.slug === slug) ?? notFound(); };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = await find(params), path = `/guides/${g.slug}`;
  return { title: g.title, description: g.intro, alternates: { canonical: path }, openGraph: { title: g.title, description: g.intro, url: path, type: "article" } };
}

/** "[words](/path)" in the text becomes a link. */
const rich = (s: string) => s.split(/(\[[^\]]+\]\([^)]+\))/).map((x, i) => {
  const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(x);
  return m ? <Link key={i} href={m[2]} className="link">{m[1]}</Link> : x;
});

export default async function GuidePage({ params }: Props) {
  const g = await find(params), path = `/guides/${g.slug}`;
  const checked = new Date(`${g.checked}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <InfoPage title={g.title} intro={g.intro} crumb="Guides">
      <JsonLd data={[
        breadcrumbLd([["Home", "/"], ["Guides", "/guides"], [g.title, path]]),
        { "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.intro, url: abs(path), image: abs("/og-image.jpg"), datePublished: g.checked, dateModified: g.checked, author: { "@id": ORG_ID }, publisher: { "@id": ORG_ID }, inLanguage: "en-UG" },
      ]} />
      <article>
        {g.sections.map((s) => (
          <Section key={s.title} title={s.title}>
            {s.text?.map((t) => <p key={t}>{rich(t)}</p>)}
            {s.list && <ul>{s.list.map((t) => <li key={t}>{rich(t)}</li>)}</ul>}
          </Section>
        ))}
        <Section title="Where this comes from">
          <ul>{g.sources.map(([name, url]) => <li key={url}><a href={url} target="_blank" rel="noreferrer" className="link">{name}</a></li>)}</ul>
          <p className="text-xs text-stone-500">Checked on {checked}. This is general information, not legal advice. Laws and fees change, so confirm with the office concerned or a lawyer before you sign or pay.</p>
        </Section>
      </article>
      <Link href={g.next[0]} className="btn-primary mt-8">{g.next[1]}</Link>
      <GuideLinks topic={g.topics[0]} skip={g.slug} title="Read next" />
      <p className="mt-4 text-sm"><Link href="/guides" className="link">All guides</Link></p>
      <TalkToUs />
    </InfoPage>
  );
}
