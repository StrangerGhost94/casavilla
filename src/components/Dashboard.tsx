import Link from "next/link";
import { RollingNumber } from "./Motion";
import { CheckCircle2, ChevronRight } from "lucide-react";
import { ugx } from "@/lib/format";
import { AttentionList, SectionTitle } from "./ui";

type Tone = "red" | "gold" | "blue" | "green";

/** Date line, page title and the two or three things people reach for most. */
export function DashHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Kampala" });
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="text-xs font-medium uppercase tracking-[0.14em] text-stone-400">{today}</div>
        <h1 className="h1 mt-0.5">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

/**
 * How much of this month's rent is paid. Money received for anything else (older debts, deposits, rent ahead) is on its
 * own line below, so it can never make this month look better than it is.
 */
export function CollectedCard({ href, stats: s }: { href: string; stats: { due_month: number; left_month: number; collected: number; olderDebts: number } }) {
  const due = s.due_month, left = Math.max(0, s.left_month), paid = due - left;
  // Never "100%" while anything is still owed.
  const pct = due ? Math.min(left > 0 ? 99 : 100, Math.round((paid / due) * 100)) : 0;
  return (
    <Link href={href} className="tap col-span-2 overflow-hidden rounded-2xl bg-brand-900 p-5 text-white shadow-card hover:bg-brand-950">
      <div className="flex items-center justify-between text-xs text-white/70"><span>This month&apos;s rent paid</span>{due > 0 && <span className="font-semibold text-gold-300">{pct}%</span>}</div>
      <div className="mt-1 text-2xl font-bold sm:text-3xl"><RollingNumber text={ugx(paid)} /></div>
      <div className="mt-4 h-2 rounded-full bg-white/15"><div className="h-2 rounded-full bg-gold-400" style={{ width: `${pct}%` }} /></div>
      <div className="mt-2 flex justify-between gap-3 text-xs text-white/70"><span>of {ugx(due)} due</span><span>{ugx(left)} still to come</span></div>
      <div className="mt-3 border-t border-white/10 pt-2.5 text-xs text-white/70">All money received this month: <span className="font-semibold text-white">{ugx(s.collected)}</span>{s.olderDebts > 0 && <>, including {ugx(s.olderDebts)} for earlier months</>}</div>
    </Link>
  );
}

/** Small tappable figure card. Long money values shrink rather than wrap. */
export function MiniStat({ href, icon, tone = "green", value, label, hint }: { href: string; icon: React.ReactNode; tone?: "green" | "red" | "gold"; value: React.ReactNode; label: React.ReactNode; hint?: React.ReactNode }) {
  const t = { green: "bg-brand-50 text-brand-700", red: "bg-maroon-50 text-maroon-600", gold: "bg-gold-50 text-gold-700" }[tone];
  return (
    <Link href={href} className="card min-w-0 p-4 transition hover:-translate-y-0.5">
      <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${t}`}>{icon}</div>
      <div className="mt-3 truncate text-base font-bold leading-tight text-brand-950 sm:text-xl">{typeof value === "string" ? <RollingNumber text={value} /> : value}</div>
      <div className="mt-1 text-xs font-medium text-stone-500">{label}</div>
      {hint && <div className="mt-0.5 text-[11px] text-stone-400">{hint}</div>}
    </Link>
  );
}

/** "To do" list showing only rows with something waiting, or an all-clear card. */
export function TodoList({ rows }: { rows: { href: string; count: number; label: string; tone: Tone; group?: string }[] }) {
  const todo = rows.filter((r) => r.count > 0);
  // Grouped by kind of work (Money, People…) so a long list scans quickly; groups with nothing waiting disappear.
  const groups = [...new Set(todo.map((r) => r.group ?? ""))];
  return (
    <div>
      <SectionTitle title={todo.length ? `To do · ${todo.length}` : "To do"} />
      {todo.length ? (groups.length > 1
        ? <div className="space-y-3">{groups.map((g) => (
            <div key={g}>
              {g && <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-500">{g}</div>}
              <AttentionList rows={todo.filter((r) => (r.group ?? "") === g)} />
            </div>
          ))}</div>
        : <AttentionList rows={todo} />) : (
        <div className="card flex items-center gap-3 p-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-brand-700"><CheckCircle2 className="h-5 w-5" /></span>
          <div><div className="text-sm font-semibold text-brand-950">All caught up</div><div className="text-xs text-stone-500">Nothing is waiting on you right now.</div></div>
        </div>
      )}
    </div>
  );
}

/** A secondary section folded into one row ("Recent payments · 6 ▸"), so the screen leads with what needs doing. */
export function Fold({ title, hint, href, open = false, children }: { title: string; hint?: string; href?: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="card group/fold mt-3 p-0">
      <summary className="tap flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm">
        <ChevronRight className="h-4 w-4 shrink-0 text-stone-400 transition group-open/fold:rotate-90" />
        <span className="font-semibold text-brand-950">{title}</span>
        {hint && <span className="min-w-0 flex-1 truncate text-xs text-stone-500">{hint}</span>}
      </summary>
      <div className="border-t border-stone-100 p-3">
        {children}
        {/* Not inside the heading above: a link within a button-like row is unreachable for screen readers. */}
        {href && <a href={href} className="link mt-3 inline-block text-xs">See all: {title}</a>}
      </div>
    </details>
  );
}
