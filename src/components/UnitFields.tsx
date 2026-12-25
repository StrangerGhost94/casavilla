import { More } from "@/components/More";
import { Money } from "@/components/Money";
import type { Unit } from "@prisma/client";
import { ugx } from "@/lib/format";
import { AMENITIES } from "@/lib/rules";
import { POLICIES, POLICY_KEYS, policyOf } from "@/lib/stay-price";

/**
 * Unit features and how it's let. Asked step by step: rooms first (they drive the photo shot list),
 * then features, then monthly vs nightly letting with the short-stay settings.
 */
export function UnitFields({ u, shortOnly = false }: { u?: Partial<Unit>; shortOnly?: boolean }) {
  return (
    <div className="col-span-full space-y-3 rounded-xl bg-stone-50 p-3">
      <div className="grid grid-cols-3 gap-2">
        <label className="min-w-0"><span className="label">Bathrooms</span><input name="bathrooms" type="number" min={0} max={20} defaultValue={u?.bathrooms ?? 1} className="input py-2" /></label>
        <label className="min-w-0"><span className="label">Size (m², optional)</span><input name="sizeSqm" type="number" min={5} defaultValue={u?.sizeSqm ?? ""} className="input py-2" /></label>
        <div className="flex flex-col justify-end gap-1 pb-1 text-xs text-stone-600">
          <label className="flex items-center gap-1.5"><input type="checkbox" name="selfContained" defaultChecked={u?.selfContained ?? true} className="accent-brand-700" /> Self-contained</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="furnished" defaultChecked={u?.furnished ?? false} className="accent-brand-700" /> Furnished</label>
        </div>
      </div>
      <More title="Features" hint={u?.amenities?.length ? u.amenities.join(", ") : "Water tank, parking, security… tap to add"}>
        <div className="flex flex-wrap gap-1.5">
          {AMENITIES.map((a) => (
            <label key={a} className="chip cursor-pointer has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-800">
              <input type="checkbox" name="amenities" value={a} defaultChecked={u?.amenities?.includes(a)} className="sr-only" />{a}
            </label>
          ))}
        </div>
      </More>
      <details open={shortOnly || u?.mode === "short"} className="rounded-xl border border-stone-200 bg-white p-3">
        <summary className="cursor-pointer list-none text-sm font-semibold text-brand-900">{shortOnly ? "Short-stay settings" : <>Letting: {u?.mode === "short" ? "short stays (nightly)" : "monthly tenancy"} — change…</>}</summary>
        <div className="mt-3 space-y-3">
          {shortOnly && <input type="hidden" name="mode" value="short" />}
          {!shortOnly && <div className="grid grid-cols-2 gap-2 text-sm">
            <label className="flex items-center gap-2 rounded-xl border border-stone-200 p-2.5 has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50"><input type="radio" name="mode" value="long" defaultChecked={(u?.mode ?? "long") === "long"} className="accent-brand-700" /> Monthly tenancy</label>
            <label className="flex items-center gap-2 rounded-xl border border-stone-200 p-2.5 has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50"><input type="radio" name="mode" value="short" defaultChecked={u?.mode === "short"} className="accent-brand-700" /> Short stays (Airbnb-style)</label>
          </div>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label><span className="label">Price / night (UGX)</span><Money name="nightlyRate" min={5000} defaultValue={u?.nightlyRate ?? ""} className="input py-2" placeholder="e.g. 150000" /></label>
            <label><span className="label">Cleaning fee</span><Money name="cleaningFee" min={0} defaultValue={u?.cleaningFee ?? 0} className="input py-2" /></label>
            <label><span className="label">Min. nights</span><input name="minNights" type="number" min={1} max={90} defaultValue={u?.minNights ?? 1} className="input py-2" /></label>
            <label><span className="label">Max. guests</span><input name="maxGuests" type="number" min={1} max={30} defaultValue={u?.maxGuests ?? 2} className="input py-2" /></label>
            <label><span className="label">Check-in from</span><input name="checkInFrom" type="time" defaultValue={u?.checkInFrom ?? "14:00"} className="input py-2" /></label>
            <label><span className="label">Check-out by</span><input name="checkOutBy" type="time" defaultValue={u?.checkOutBy ?? "10:00"} className="input py-2" /></label>
          </div>
          <More title="Weekend price & discounts" hint={[u?.weekendRate && `${ugx(u.weekendRate)} Fri & Sat`, u?.weeklyPct && `${u.weeklyPct}% off a week`, u?.monthlyPct && `${u.monthlyPct}% off a month`].filter(Boolean).join(" · ") || "Off: every night is the same price"}>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label><span className="label">Friday & Saturday nights (UGX)</span><Money name="weekendRate" min={5000} defaultValue={u?.weekendRate ?? ""} className="input py-2" placeholder="Same as other nights" /></label>
              <label><span className="label">% off 7 nights or more</span><input name="weeklyPct" type="number" min={0} max={80} defaultValue={u?.weeklyPct ?? 0} className="input py-2" /></label>
              <label><span className="label">% off 28 nights or more</span><input name="monthlyPct" type="number" min={0} max={80} defaultValue={u?.monthlyPct ?? 0} className="input py-2" /></label>
            </div>
          </More>
          <More title="If a guest cancels" hint={`${policyOf(u?.cancelPolicy ?? "standard").name}: ${policyOf(u?.cancelPolicy ?? "standard").text}`}>
            <div className="space-y-2 text-sm">
              {POLICY_KEYS.map((k) => <label key={k} className="flex items-start gap-2 rounded-xl border border-stone-200 p-2.5 has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50"><input type="radio" name="cancelPolicy" value={k} defaultChecked={(u?.cancelPolicy ?? "standard") === k} className="mt-0.5 accent-brand-700" /><span><b>{POLICIES[k].name}</b><span className="block text-xs text-stone-600">{POLICIES[k].text}</span></span></label>)}
              <p className="text-xs text-stone-500">Bookings already made keep the rule they were made under. If CasaVilla cancels, the guest always gets everything back.</p>
            </div>
          </More>
          <label className="block"><span className="label">House rules</span><textarea name="houseRules" rows={2} maxLength={2000} defaultValue={u?.houseRules ?? ""} className="input" placeholder="e.g. No parties. No smoking indoors. Quiet after 10pm." /></label>
          <p className="text-[12px] text-stone-500">Short-stay units appear under Short stays with a booking calendar instead of the monthly listings.{!shortOnly && " Christmas prices and arrival details are set on the Short stays page."}</p>
        </div>
      </details>
    </div>
  );
}
