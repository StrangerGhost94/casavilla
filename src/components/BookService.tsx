"use client";
import { useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { bookService } from "@/app/market-actions";
import { REPEAT, SLOT, hasPrices, priceJob, slotsLeft, templateFor, type Choices, type Pricing, type Repeat, type Slot } from "@/lib/service-pricing";
import { Submit } from "./client";

const ugx = (n: number) => `UGX ${n.toLocaleString("en-US")}`;
const chip = (on: boolean) => `rounded-xl border px-3 py-2.5 text-left text-sm transition ${on ? "border-brand-700 bg-brand-50 font-semibold text-brand-900" : "border-stone-200 bg-white text-stone-700"}`;

function Counter({ label, sub, n, max, step = 1, set }: { label: string; sub?: string; n: number; max: number; step?: number; set: (n: number) => void }) {
  return (
    <div className="flex items-center gap-2 px-3 py-2">
      <span className="min-w-0 flex-1"><span className="block text-sm text-stone-800">{label}</span>{sub && <span className="block text-xs text-stone-500">{sub}</span>}</span>
      <button type="button" aria-label={`Less: ${label}`} disabled={!n} onClick={() => set(Math.max(0, n - step))} className="flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 text-stone-700 disabled:opacity-40"><Minus className="h-4 w-4" /></button>
      <input aria-label={label} inputMode="numeric" value={n} onChange={(e) => set(Math.min(max, Number(e.target.value.replace(/\D/g, "")) || 0))} className="w-10 bg-transparent text-center text-base font-semibold" />
      <button type="button" aria-label={`More: ${label}`} disabled={n >= max} onClick={() => set(Math.min(max, n + step))} className="flex h-9 w-9 items-center justify-center rounded-full border border-brand-700 text-brand-800 disabled:opacity-40"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

/** Books one service: tap what is needed and see the total change. The server works the total out again before booking. */
export function BookService({ serviceId, category, pricing, provider, today, start }: { serviceId: number; category: string; pricing: Pricing | null; provider: string; today: string; start?: string }) {
  const t = templateFor(category), priced = hasPrices(category, pricing);
  const offered = priced ? t.options.filter((o) => pricing.base[o.key]) : [];
  const wanted = offered.find((o) => o.key === start)?.key;
  const [c, setC] = useState<Choices>({ tier: t.kind === "tiers" ? wanted ?? offered[0]?.key : undefined, tasks: t.kind === "tasks" && wanted ? { [wanted]: 1 } : {}, addons: [], counts: {}, extras: [], repeat: null });
  const [day, setDay] = useState(""), [slot, setSlot] = useState<Slot>("morning");
  const r = useMemo(() => (priced ? priceJob(category, pricing, c, { sameDay: day === today, slot }) : null), [priced, category, pricing, c, day, slot, today]);
  const flip = (k: "addons" | "extras", v: string) => setC((x) => ({ ...x, [k]: x[k]?.includes(v) ? x[k]!.filter((y) => y !== v) : [...(x[k] ?? []), v] }));
  const open = slotsLeft(day === today);
  const nothing = t.kind !== "tiers" && !Object.values(c.tasks ?? {}).some(Boolean);
  const max = new Date(Date.parse(`${today}T00:00:00Z`) + 89 * 86400000).toISOString().slice(0, 10);
  return (
    <form action={bookService} className="space-y-4">
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="choices" value={JSON.stringify(c)} />
      {r?.ok && <input type="hidden" name="shown" value={r.total} />}
      {priced && offered.length > 0 && (
        <fieldset>
          <legend className="label">{t.ask}</legend>
          {t.kind === "tiers" ? (
            <div className="grid grid-cols-1 gap-2">
              {offered.map((o) => (
                <label key={o.key} className={`${chip(c.tier === o.key)} flex cursor-pointer items-center justify-between gap-2`}>
                  <input type="radio" className="sr-only" name={`tier-${serviceId}`} checked={c.tier === o.key} onChange={() => setC((x) => ({ ...x, tier: o.key }))} />
                  <span>{o.label}</span><span className="shrink-0 text-xs font-semibold">{ugx(pricing.base[o.key])}</span>
                </label>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
              {offered.map((o) => <Counter key={o.key} label={o.label} sub={ugx(pricing.base[o.key])} n={c.tasks?.[o.key] ?? 0} max={500} set={(n) => setC((x) => ({ ...x, tasks: { ...x.tasks, [o.key]: n } }))} />)}
            </div>
          )}
          {nothing && !!pricing.callout && <p className="mt-1 text-xs text-stone-500">Not sure? Leave them at 0. The provider comes to look, then sends a price for you to approve.</p>}
        </fieldset>
      )}
      {priced && t.counts?.some((x) => pricing.counts[x.key]) && (
        <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
          {t.counts.filter((x) => pricing.counts[x.key]).map((x) => <Counter key={x.key} label={x.label} sub={`${ugx(pricing.counts[x.key])} each ${x.unit}`} n={c.counts?.[x.key] ?? 0} max={x.max} set={(n) => setC((y) => ({ ...y, counts: { ...y.counts, [x.key]: n } }))} />)}
        </div>
      )}
      {priced && ([["addons", "Add extras", t.addons, pricing.addons, (n: number) => `+${ugx(n)}`], ["extras", "Anything special?", t.extras, pricing.pct, (n: number) => `+${n}%`]] as const).map(([k, title, items, prices, show]) => {
        const list = items?.filter((x) => prices[x.key]) ?? [];
        return list.length > 0 && (
          <fieldset key={k}><legend className="label">{title}</legend>
            <div className="flex flex-wrap gap-2">
              {list.map((x) => <button key={x.key} type="button" aria-pressed={!!c[k]?.includes(x.key)} onClick={() => flip(k, x.key)} className={chip(!!c[k]?.includes(x.key))}>{x.label} <span className="text-xs text-stone-500">{show(prices[x.key])}</span></button>)}
            </div>
          </fieldset>
        );
      })}
      <div className="grid grid-cols-1 gap-3 min-[430px]:grid-cols-2">
        <label className="min-w-0"><span className="label">Which day?</span><input type="date" name="day" required={priced} min={today} max={max} value={day} onChange={(e) => { const v = e.target.value, left = slotsLeft(v === today); setDay(v); if (left.length && !left.includes(slot)) setSlot(left[0]); }} className="input min-w-0" /></label>
        <label className="min-w-0"><span className="label">What time?</span><select name="slot" value={slot} onChange={(e) => setSlot(e.target.value as Slot)} className="input">{(open.length ? open : (Object.keys(SLOT) as Slot[])).map((k) => <option key={k} value={k}>{SLOT[k]}</option>)}</select></label>
        {!open.length && <p className="text-xs text-maroon-600 min-[430px]:col-span-2">It&apos;s too late for a visit today. Choose another day.</p>}
      </div>
      {priced && t.repeats && !nothing && (
        <fieldset><legend className="label">How often?</legend>
          <div className="flex flex-wrap gap-2">
            {([null, ...t.repeats] as (Repeat | null)[]).map((k) => (
              <button key={k ?? "once"} type="button" aria-pressed={(c.repeat ?? null) === k} onClick={() => setC((x) => ({ ...x, repeat: k }))} className={chip((c.repeat ?? null) === k)}>
                {k ? REPEAT[k].label : "Just once"}{k && pricing.off[k] ? <span className="ml-1 text-xs font-semibold text-brand-700">{pricing.off[k]}% off</span> : null}
              </button>
            ))}
          </div>
          {c.repeat && <p className="mt-1 text-xs text-stone-500">The next visit is booked each time one is finished. Stop whenever you like.</p>}
        </fieldset>
      )}
      <label className="block"><span className="label">Where, and anything they should know</span>
        <textarea name="description" rows={2} className="input" required maxLength={2000} placeholder={priced ? "e.g. Kira, blue gate near the church. There is a dog." : "What needs doing and where"} /></label>
      {r && (r.ok ? (
        <div className="rounded-2xl bg-brand-50/70 p-3 text-sm">
          {r.lines.length > 1 && <ul className="mb-2 space-y-1 border-b border-brand-100 pb-2 text-stone-600">{r.lines.map((l) => <li key={l.label} className="flex justify-between gap-3"><span className="min-w-0">{l.label}</span><span className="shrink-0">{l.amount < 0 ? "−" : ""}{Math.abs(l.amount).toLocaleString("en-US")}</span></li>)}</ul>}
          <div className="flex justify-between gap-3 text-base font-bold text-brand-950"><span>{r.needsQuote ? "Visit only" : "Total"}</span><span aria-live="polite" data-total={r.total}>{ugx(r.total)}</span></div>
          {t.note && <p className="mt-1 text-xs text-stone-500">{t.note}</p>}
        </div>
      ) : <p className="text-sm text-maroon-600">{r.error}</p>)}
      <Submit className={`btn-primary w-full ${(r && !r.ok) || !open.length ? "pointer-events-none opacity-50" : ""}`}>{r?.ok ? `Book for ${ugx(r.total)}` : "Send request"}</Submit>
      <p className="text-center text-[12px] text-stone-500">{priced ? `${provider} confirms the visit. You pay when the work is done, and any change in price needs your approval.` : `${provider} replies with a quote. Nothing is charged until you accept.`}</p>
    </form>
  );
}
