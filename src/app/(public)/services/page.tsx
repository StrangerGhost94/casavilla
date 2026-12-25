import { rotate } from "@/lib/rotate";
import Link from "next/link";
import { ArrowDownUp, Check, MapPin, MessageCircle, Wrench, X } from "lucide-react";
import { BUILD_CATEGORIES, SERVICE_CATEGORIES } from "@/db";
import { activeProviders } from "@/lib/queries";
import { getUser } from "@/lib/auth";
import { categoryLabel } from "@/lib/icons";
import { LocationPicker } from "@/components/LocationPicker";
import { ProviderCard } from "@/components/MarketCards";
import { ServicesTop } from "@/components/ServicesTop";
import { crumbText, trailFor } from "@/lib/geo";
import { waLink } from "@/lib/social";
import { providerHref } from "@/lib/seo";
import { hasPrices, priceJob, rankValue, templateFor } from "@/lib/service-pricing";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Plumbers, Electricians, Cleaners & More in Kampala",
  description: "Vetted home service providers in Kampala and Uganda: plumbers, electricians, cleaners, painters, carpenters, pest control and interior designers. Rated after every job. Building? CasaVilla designs and builds.",
  alternates: { canonical: "/services" },
};

const sorts = [["", "Top rated"], ["price", "Lowest price"], ["jobs", "Most jobs done"]] as const;

export default async function Services({ searchParams }: { searchParams: Promise<{ category?: string; q?: string; in?: string; sort?: string; job?: string }> }) {
  const sp = await searchParams;
  const { category, q, in: inId } = sp;
  const area = await trailFor(inId);
  const inArea = area.length > 1 ? inId : undefined;
  const [all, everyone, me] = await Promise.all([activeProviders(category, inArea), category ? activeProviders(undefined, inArea) : null, getUser()]);
  // How many providers offer each category (in the chosen area), for the tiles.
  const perCat = new Map([...SERVICE_CATEGORIES, ...BUILD_CATEGORIES].map((c) => [c as string, (everyone ?? all).filter((p) => p.categories.has(c)).length]));
  const needle = q?.trim().toLowerCase();
  // Those with the same rating take turns at the top; before, whoever joined first always won.
  const fair = rotate(all, (p) => ({ id: p.id }));
  const found = needle ? fair.filter((p) => [p.name, p.area, p.bio, ...p.categories].some((s) => s?.toLowerCase().includes(needle))) : fair;
  const list = [...found].sort(
    sp.sort === "price" ? (a, b) => (a.from ?? Infinity) - (b.from ?? Infinity)
      : sp.sort === "jobs" ? (a, b) => b.jobsDone - a.jobsDone
      : (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.jobsDone - a.jobsDone,
  );
  // Comparing one job: what each provider charges for exactly that, next to their rating.
  const t = category ? templateFor(category) : null;
  const wanted = t?.options.find((o) => o.key === sp.job);
  const visit = t?.callout && sp.job === "visit" ? t.callout : null;
  const comparing = !!category && !!(wanted || visit);
  const offer = (p: (typeof all)[number]) => p.services.filter((s) => s.category === category && hasPrices(s.category, s.pricing)).flatMap((s) => {
    const r = priceJob(s.category, s.pricing!, wanted ? { tier: wanted.key, tasks: { [wanted.key]: 1 } } : {}, { sameDay: false, slot: "morning" });
    return r.ok ? [{ id: s.id, price: r.total }] : [];
  }).sort((a, b) => a.price - b.price)[0];
  const ranked = comparing ? rankValue(found.map((p) => { const o = offer(p); return { p, service: o?.id, price: o?.price ?? null, rating: p.rating, ratings: p.ratings }; })) : [];
  if (sp.sort === "price") ranked.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  if (sp.sort === "jobs") ranked.sort((a, b) => b.p.jobsDone - a.p.jobsDone);
  const withPrice = ranked.filter((r) => r.price != null);
  const best = withPrice.length > 1 ? Math.max(...withPrice.map((r) => r.score)) : null, cheapest = withPrice.length > 1 ? Math.min(...withPrice.map((r) => r.price!)) : null;
  const keep = { category, q, in: inId, sort: sp.sort, job: comparing ? sp.job : undefined };
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ ...keep, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/services${p.size ? `?${p}` : ""}`;
  };
  const sortName = (k: string, l: string) => (!k && comparing ? "Best value" : l);
  const sortLabel = sortName(sp.sort ?? "", sorts.find(([k]) => k === (sp.sort ?? ""))?.[1] ?? "Top rated");
  const label = category ? categoryLabel[category] ?? category : null;
  const wa = waLink(`Hello CasaVilla, I need ${label ? label.toLowerCase() : "help at home"}${area.length > 1 ? ` in ${area[area.length - 1].name}` : ""}.`);

  return (
    <main>
      <ServicesTop q={q} keep={keep} category={category} counts={perCat} href={href} />

      <div className="mx-auto max-w-6xl px-4">
        <details className="mt-4 rounded-2xl border border-stone-200 bg-white p-3" open={area.length > 1}>
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-brand-900"><MapPin className="h-4 w-4" /> Who covers my area?{area.length > 1 && <span className="font-normal text-stone-500"> · {crumbText(area, true)}</span>}</summary>
          <form className="mt-3">
            {Object.entries(keep).filter(([k, v]) => k !== "in" && v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <LocationPicker name="in" initial={area} label="" compact />
            <button className="btn-primary btn-sm mt-3 w-full">Show providers here</button>
          </form>
        </details>

        {t && (t.options.length > 0 || t.callout) && (
          <section className="mt-4 rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="font-semibold text-brand-950">Compare prices for your job</h2>
            <p className="text-xs text-stone-500">{t.ask || "What do you need?"} Pick one to see what each provider charges.</p>
            <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
              {[...t.options.map((o) => [o.key, o.label]), ...(t.callout ? [["visit", t.kind === "visit" ? t.callout : "Not sure, come and look"]] : [])].map(([k, l]) => (
                <Link key={k} scroll={false} href={href({ job: comparing && sp.job === k ? undefined : k })} aria-current={sp.job === k ? "true" : undefined} className={`shrink-0 rounded-xl border px-3 py-2 text-sm ${sp.job === k ? "border-brand-700 bg-brand-50 font-semibold text-brand-900" : "border-stone-200 text-stone-700"}`}>{l}</Link>
              ))}
            </div>
            {comparing && <p className="mt-3 text-xs text-stone-500">{withPrice.length ? "Best value weighs the rating first, then the price. Extras and same-day charges are added when you book." : "Nobody has set a price for this yet. Ask for a quote instead."}</p>}
          </section>
        )}

        <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-brand-950">{label ?? "All providers"}{area.length > 1 ? ` in ${area[area.length - 1].name}` : ""}</h2>
            <p className="text-xs text-stone-500">{list.length} provider{list.length === 1 ? "" : "s"}</p>
          </div>
          <details className="relative">
            <summary className="chip cursor-pointer list-none"><ArrowDownUp className="h-3.5 w-3.5" /> {sortLabel}</summary>
            <div className="absolute right-0 z-20 mt-2 w-44 overflow-hidden rounded-xl border border-stone-200 bg-white py-1 shadow-float">
              {sorts.map(([k, name]) => [k, sortName(k, name)] as const).map(([k, l]) => (
                <Link key={l} href={href({ sort: k || undefined })} className={`flex items-center justify-between px-3 py-2 text-sm hover:bg-stone-50 ${l === sortLabel ? "font-semibold text-brand-800" : "text-stone-700"}`}>{l}{l === sortLabel && <Check className="h-4 w-4" />}</Link>
              ))}
            </div>
          </details>
        </div>
        {(category || q || area.length > 1) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {label && <Link href={href({ category: undefined, job: undefined })} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100">{label} <X className="h-3 w-3" /></Link>}
            {q && <Link href={href({ q: undefined })} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100">“{q}” <X className="h-3 w-3" /></Link>}
            {area.length > 1 && <Link href={href({ in: undefined })} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100">{area[area.length - 1].name} <X className="h-3 w-3" /></Link>}
            <Link href="/services" className="text-xs font-semibold text-stone-500 hover:underline">Clear all</Link>
          </div>
        )}

        {list.length > 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {comparing
              ? ranked.map((r) => <ProviderCard key={r.p.id} p={r.p} job={{ price: r.price, badge: r.price == null ? undefined : r.score === best ? "Best value" : r.price === cheapest ? "Lowest price" : undefined, href: r.service ? `${providerHref(r.p)}?service=${r.service}&job=${sp.job}#services` : providerHref(r.p) }} />)
              : list.map((p) => <ProviderCard key={p.id} p={p} />)}
          </div>
        ) : (
          <div className="mt-4 rounded-3xl border border-dashed border-stone-300 bg-white/70 px-6 py-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Wrench className="h-6 w-6" /></div>
            <div className="mt-3 font-semibold text-brand-950">{label && !q ? `No ${label.toLowerCase()} listed here yet` : "No providers found"}</div>
            <p className="mt-1 text-sm text-stone-500">{label && !q ? "Tell CasaVilla what you need and we'll look for someone for you." : area.length > 1 ? "Nobody covers this exact area yet. Try the district instead." : "Try another category or a different search."}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {label && !q && <a href={wa} className="btn-primary btn-sm"><MessageCircle className="h-4 w-4" /> Ask CasaVilla to find one</a>}
              <Link href="/services" className="btn-outline btn-sm">See all providers</Link>
            </div>
          </div>
        )}

        <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col items-start gap-3 rounded-3xl bg-brand-900 p-5 text-white">
            <div>
              <div className="font-semibold">Not sure who to call?</div>
              <p className="text-sm text-white/70">Tell us the problem. We&apos;ll send the right person.</p>
            </div>
            <a href={wa} className="btn-gold"><MessageCircle className="h-4 w-4" /> Ask on WhatsApp</a>
          </div>
          {/* Invite new providers; a provider sees their own services instead; other signed-in people don't need it. */}
          {(!me || me.role === "provider") && (
            <div className="flex flex-col items-start gap-3 rounded-3xl border border-stone-200 bg-white p-5">
              <div>
                <div className="font-semibold text-brand-950">{me ? "Your services" : "Do you offer a service?"}</div>
                <p className="text-sm text-stone-500">{me ? "Keep your services, prices and areas up to date to get more jobs." : "Get jobs from landlords and tenants across Kampala, and sell supplies in the shop."}</p>
              </div>
              <Link href={me ? "/provider/services" : "/register?role=provider"} className="btn-outline">{me ? "Manage my services" : "Become a provider"}</Link>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
