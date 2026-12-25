import { Check, CheckCheck, ClipboardCheck, Hammer, MapPin, Navigation } from "lucide-react";
import { fmtDateTime } from "@/lib/format";
import type { track } from "@/lib/job-track";

const ICON = { booked: ClipboardCheck, accepted: Check, onway: Navigation, arrived: MapPin, working: Hammer, done: CheckCheck } as const;
type Track = NonNullable<ReturnType<typeof track>>;

/** The bar on its own, for lists. */
export function TrackBar({ percent, live = false, className = "" }: { percent: number; live?: boolean; className?: string }) {
  return (
    <div role="progressbar" aria-label="Job progress" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className={`h-2 overflow-hidden rounded-full bg-stone-200 ${className}`}>
      <div className={`h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none ${percent === 100 ? "bg-brand-600" : "bg-gold-400"} ${live ? "animate-pulse motion-reduce:animate-none" : ""}`} style={{ width: `${percent}%` }} />
    </div>
  );
}

/** The road from booked to finished, like following a delivery: how far along it is, and when each step happened. */
export function JobTrack({ t, visit }: { t: Track; visit?: string | null }) {
  return (
    <section className="card" aria-label="Job progress">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div aria-live="polite" className="text-lg font-bold text-brand-950">{t.headline}</div>
          {visit && <div className="text-xs text-stone-500">Visit: {visit}</div>}
        </div>
        <div className="shrink-0 text-sm font-bold text-brand-800">{t.percent}%</div>
      </div>
      <TrackBar percent={t.percent} live={t.percent < 100} className="mt-3 h-2.5" />
      <ol className="mt-5">
        {t.steps.map((s, i) => {
          const I = ICON[s.key as keyof typeof ICON], last = i === t.steps.length - 1;
          return (
            <li key={s.key} aria-current={s.state === "now" ? "step" : undefined} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${s.state === "done" ? "bg-brand-700 text-white" : s.state === "now" ? "bg-gold-400 text-brand-950 ring-4 ring-gold-100" : "bg-stone-100 text-stone-400"}`}><I className="h-4 w-4" /></span>
                {!last && <span className={`my-1 w-0.5 flex-1 rounded-full ${s.state === "done" ? "bg-brand-700" : "bg-stone-200"}`} />}
              </div>
              <div className={`flex min-w-0 flex-1 items-baseline justify-between gap-2 pt-1.5 ${last ? "" : "pb-5"}`}>
                <span className={`text-sm ${s.state === "next" ? "text-stone-400" : "font-semibold text-stone-800"}`}>{s.label}</span>
                {s.at && s.state !== "next" && <span className="shrink-0 text-xs text-stone-500">{fmtDateTime(s.at)}</span>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
