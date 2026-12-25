"use client";
import { useState } from "react";
import { saveService } from "@/app/provider/actions";
import { AUTO, REPEAT, templateFor, type Opt, type Pricing } from "@/lib/service-pricing";
import { Submit } from "./client";

type S = { id: number; category: string; title: string; description: string | null; priceFrom: number | null; active: boolean; pricing: Pricing | null };

function Amounts({ title, items, pre, values, unit = "UGX" }: { title: string; items: Opt[]; pre: string; values?: Record<string, number>; unit?: string }) {
  return (
    <fieldset>
      <legend className="label">{title}</legend>
      <div className="divide-y divide-stone-100 rounded-xl border border-stone-200">
        {items.map((x) => (
          <label key={x.key} className="flex items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1 text-sm text-stone-700">{x.label}</span>
            <input name={`${pre}.${x.key}`} type="number" inputMode="numeric" min={0} defaultValue={values?.[x.key] ?? ""} placeholder={unit} className={`input py-2 text-right ${unit === "%" ? "w-20" : "w-32"}`} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Add or edit a service. The price boxes change with the kind of work, because a clean and a leaking pipe aren't priced alike. */
export function ServiceForm({ s, groups }: { s?: S; groups: { label: string; items: string[] }[] }) {
  const [cat, setCat] = useState(s?.category ?? groups[0].items[0]);
  const t = templateFor(cat), p = s && s.category === cat ? s.pricing : null;
  const known = groups.some((g) => g.items.includes(cat));
  return (
    <form action={saveService} className="space-y-4">
      {s && <input type="hidden" name="id" value={s.id} />}
      {s && <input type="hidden" name="active" value={s.active ? "on" : "off"} />}
      <label className="block"><span className="label">Kind of work</span>
        <select name="category" value={cat} onChange={(e) => setCat(e.target.value)} className="input">
          {!known && <option value={cat} disabled>{cat} (no longer offered)</option>}
          {groups.map((g) => <optgroup key={g.label} label={g.label}>{g.items.map((c) => <option key={c}>{c}</option>)}</optgroup>)}
        </select>
      </label>
      <label className="block"><span className="label">Title</span><input name="title" defaultValue={s?.title} className="input" required maxLength={120} placeholder="e.g. Home cleaning" /></label>
      <label className="block"><span className="label">Description (optional)</span><textarea name="description" defaultValue={s?.description ?? ""} rows={2} className="input" /></label>
      <div key={cat} className="space-y-4 rounded-2xl bg-stone-50 p-3">
        <div>
          <div className="text-sm font-semibold text-brand-950">Your prices</div>
          <p className="text-xs text-stone-500">{t.how} Leave blank anything you don&apos;t offer.</p>
        </div>
        {t.callout && (
          <label className="flex items-center gap-3"><span className="min-w-0 flex-1 text-sm font-medium text-stone-700">{t.callout}</span>
            <input name="callout" type="number" inputMode="numeric" min={0} defaultValue={p?.callout ?? ""} placeholder="UGX" className="input w-32 py-2 text-right" /></label>
        )}
        {t.options.length > 0 && <Amounts title={t.kind === "tiers" ? "Price for each size" : "Price for each job"} items={t.options} pre="b" values={p?.base} />}
        {t.counts && <Amounts title="Price for each extra" items={t.counts.map((c) => ({ key: c.key, label: `${c.label} (each ${c.unit})` }))} pre="c" values={p?.counts} />}
        {t.addons && <Amounts title="Extras customers can tap" items={t.addons} pre="a" values={p?.addons} />}
        {(t.extras || t.auto) && <Amounts title="Added on top (%)" items={[...(t.extras ?? []), ...(t.auto ?? []).map((k) => ({ key: k, label: AUTO[k] }))]} pre="x" values={p?.pct} unit="%" />}
        {t.repeats && (
          <Amounts title="Discount for regular visits (%)" items={t.repeats.map((k) => ({ key: k, label: REPEAT[k].label }))} pre="r" unit="%"
            values={p ? (p.off as Record<string, number>) : Object.fromEntries(t.repeats.filter((k) => REPEAT[k].off).map((k) => [k, REPEAT[k].off]))} />
        )}
        <label className="flex items-center gap-3 border-t border-stone-200 pt-3"><span className="min-w-0 flex-1 text-xs text-stone-500">No fixed prices? Give a “from” price and send a quote for each job.</span>
          <input name="priceFrom" aria-label="Price from" type="number" inputMode="numeric" min={0} defaultValue={p ? "" : s?.priceFrom ?? ""} placeholder="From (UGX)" className="input w-32 py-2 text-right" /></label>
      </div>
      <Submit className={s ? "btn-primary btn-sm" : "btn-primary w-full"}>{s ? "Save" : "Add service"}</Submit>
    </form>
  );
}
