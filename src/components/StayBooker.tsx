"use client";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useActionState, useMemo, useState } from "react";
import { bookStay } from "@/app/stay-actions";
import { useNudge } from "@/components/client";
import { addDays, canStart, DAYS_AHEAD, freeUntil, lastOut, nightsBetween, policyOf, priceLines, quote, type StayRates } from "@/lib/stay-price";
import { FullScreenLoader, Spinner } from "./Loaders";

const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;
const nice = (d: string, o: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** One month at a time: tap the day you arrive, then the day you leave. */
function Dates({ from, to, taken, today, minNights, onPick }: { from: string; to: string; taken: Set<string>; today: string; minNights: number; onPick: (from: string, to: string) => void }) {
  const [month, setMonth] = useState((from || today).slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7;
  const go = (n: number) => setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  const leaving = !!from && !to; // the next tap is the day they leave
  const soonest = leaving ? addDays(from, minNights) : "", latest = leaving ? lastOut(from, taken) : "";
  const canEnd = (d: string) => leaving && d >= soonest && d <= latest;
  const tap = (d: string) => (canEnd(d) ? onPick(from, d) : onPick(d, ""));
  return (
    <div>
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => go(-1)} disabled={month <= today.slice(0, 7)} aria-label="Previous month" className="flex h-10 w-10 items-center justify-center rounded-full text-brand-800 hover:bg-stone-100 disabled:opacity-30"><ChevronLeft className="h-5 w-5" /></button>
        <div className="text-sm font-semibold text-brand-950" aria-live="polite">{first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</div>
        <button type="button" onClick={() => go(1)} disabled={month >= addDays(today, DAYS_AHEAD).slice(0, 7)} aria-label="Next month" className="flex h-10 w-10 items-center justify-center rounded-full text-brand-800 hover:bg-stone-100 disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <div key={d} className="pb-1 text-[12px] font-medium text-stone-500" aria-hidden>{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`l${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, "0")}`;
          const on = d === from || d === to, inside = !!to && d > from && d < to;
          const ok = canEnd(d) || canStart(d, taken, today, minNights), gone = d >= today && taken.has(d);
          return (
            <button key={d} type="button" disabled={!ok} onClick={() => tap(d)} aria-pressed={on || inside}
              aria-label={`${nice(d, { weekday: "long", day: "numeric", month: "long" })}${d === from ? ", check-in" : d === to ? ", check-out" : gone && !ok ? ", booked" : ""}`}
              className={`flex h-10 items-center justify-center text-sm transition ${on ? "rounded-xl bg-brand-800 font-bold text-white" : inside ? "bg-brand-100 text-brand-900" : ok ? "rounded-xl font-medium text-stone-800 hover:bg-brand-50" : gone ? "text-stone-400 line-through" : "text-stone-400"}`}>{i + 1}</button>
          );
        })}
      </div>
    </div>
  );
}

/** Dates on a calendar, the exact price as it will be charged, then Mobile Money. The server re-checks everything. */
export function StayBooker({ unitId, rates, cancelPolicy, minNights, maxGuests, booked, today, phone, initial }: {
  unitId: number; rates: StayRates; cancelPolicy: string; minNights: number; maxGuests: number; booked: string[]; today: string;
  /** Empty when nobody is signed in: they can look at dates and prices, then sign up to book. */
  phone: string | null;
  initial?: { checkIn?: string; checkOut?: string; guests?: number };
}) {
  const [state, action, pending] = useActionState(bookStay, undefined);
  useNudge(pending);
  const taken = useMemo(() => new Set(booked), [booked]);
  const usable = (a?: string, b?: string) => !!a && !!b && canStart(a, taken, today, minNights) && b >= addDays(a, minNights) && b <= lastOut(a, taken);
  const asked = initial?.checkIn && initial.checkOut ? `${nice(initial.checkIn)} to ${nice(initial.checkOut)}` : null;
  const start = usable(initial?.checkIn, initial?.checkOut);
  const [[checkIn, checkOut], setDates] = useState<[string, string]>(start ? [initial!.checkIn!, initial!.checkOut!] : ["", ""]);
  const [guests, setGuests] = useState(Math.min(maxGuests, Math.max(1, initial?.guests ?? 1)));
  const [touched, setTouched] = useState(false);
  const q = checkIn && checkOut ? quote(rates, checkIn, checkOut) : null;
  const free = q ? freeUntil(cancelPolicy, checkIn, today) : null;
  const back = `/stays/${unitId}?${new URLSearchParams({ ...(q ? { checkIn, checkOut } : {}), guests: String(guests) })}`;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="checkIn" value={checkIn} /><input type="hidden" name="checkOut" value={checkOut} /><input type="hidden" name="seen" value={q?.total ?? ""} />
      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-stone-200 text-sm">
        <div className={`px-3 py-2 ${!checkIn ? "bg-brand-50" : ""}`}><div className="text-[12px] text-stone-500">Check-in</div><div className="font-semibold text-brand-950">{checkIn ? nice(checkIn) : "Tap a day"}</div></div>
        <div className={`border-l border-stone-200 px-3 py-2 ${checkIn && !checkOut ? "bg-brand-50" : ""}`}><div className="text-[12px] text-stone-500">Check-out</div><div className="font-semibold text-brand-950">{checkOut ? nice(checkOut) : checkIn ? "Tap a day" : "–"}</div></div>
      </div>
      {asked && !start && !touched && <p className="rounded-xl bg-gold-50 p-2.5 text-xs text-gold-800">{asked} isn&apos;t free here. Choose other days.</p>}
      <Dates from={checkIn} to={checkOut} taken={taken} today={today} minNights={minNights} onPick={(a, b) => { setTouched(true); setDates([a, b]); }} />
      <p className="text-xs text-stone-500" aria-live="polite">
        {checkIn && !checkOut ? `Now the day you leave${minNights > 1 ? `, ${minNights} nights or more later` : ""}.` : q ? <button type="button" className="link" onClick={() => setDates(["", ""])}>Clear dates</button> : `Crossed-out nights are booked.${minNights > 1 ? ` ${minNights} nights or more.` : ""}`}
      </p>
      <label className="block"><span className="label">Guests</span>
        <select name="guests" value={guests} onChange={(e) => setGuests(Number(e.target.value))} className="input">{Array.from({ length: maxGuests }, (_, i) => <option key={i} value={i + 1}>{plural(i + 1, "guest")}</option>)}</select>
      </label>
      {q && (
        <div className="space-y-1 rounded-xl bg-stone-50 p-3 text-sm">
          {priceLines(q.prices).map((l) => <div key={l.price} className="flex justify-between gap-2"><span>{ugx(l.price)} × {plural(l.n, "night")}</span><span>{ugx(l.price * l.n)}</span></div>)}
          {q.discount > 0 && <div className="flex justify-between gap-2 text-brand-700"><span>{q.nights >= 28 ? "Monthly" : "Weekly"} discount ({q.pct}%)</span><span>−{ugx(q.discount)}</span></div>}
          {q.cleaningFee > 0 && <div className="flex justify-between gap-2"><span>Cleaning, once</span><span>{ugx(q.cleaningFee)}</span></div>}
          <div className="flex justify-between gap-2 border-t border-stone-200 pt-1 font-bold"><span>Total for {plural(q.nights, "night")}</span><span>{ugx(q.total)}</span></div>
        </div>
      )}
      {q && <p className="text-xs text-stone-600">{free ? <><b className="text-brand-800">Free cancellation until {nice(free)}.</b> </> : null}{!free && policyOf(cancelPolicy).text}</p>}
      {phone === null ? (
        <Link href={`/register?role=tenant&next=${encodeURIComponent(back)}`} className="btn-primary btn-lg w-full">{q ? "Sign up to book" : "Sign up or sign in to book"}</Link>
      ) : q && (
        <>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <input name="phone" defaultValue={phone.replace("+256", "0")} inputMode="tel" className="input" placeholder="Mobile Money number" aria-label="Mobile Money number" required />
            <select name="network" aria-label="Mobile Money network" className="input w-auto"><option value="">Auto</option><option value="mtn">MTN</option><option value="airtel">Airtel</option></select>
          </div>
          <label className="flex items-start gap-2 text-xs text-stone-600"><input type="checkbox" name="agree" required className="mt-0.5 accent-brand-700" /> I agree to the house rules and the cancellation rule, and to pay for the whole stay now.</label>
        </>
      )}
      {state?.error && <div role="alert" className="rounded-xl bg-maroon-50 p-3 text-sm text-maroon-600">{state.error}</div>}
      <FullScreenLoader show={pending} title="Holding your nights and sending the payment request…" note="Keep this page open. Your phone will ask for your Mobile Money PIN in a moment." />
      {phone !== null && <button className="btn-primary btn-lg w-full" disabled={pending || !q} aria-busy={pending}>{pending ? <Spinner label="Sending payment request…" /> : q ? `Book & pay ${ugx(q.total)}` : "Choose your dates"}</button>}
    </form>
  );
}
