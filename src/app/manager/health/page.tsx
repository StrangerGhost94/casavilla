import Link from "next/link";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { db } from "@/db";
import { requireSuperAdmin } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { runChecks } from "@/lib/integrity";
import { METRICS, vitalsSummary } from "@/lib/vitals";
import { recentErrors } from "@/lib/app-errors";
import { provider } from "@/lib/momo";
import { IDLE_MINUTES } from "@/lib/idle-minutes";
import { mailConfigured } from "@/lib/mail";
import { reminderCap, remindersSentToday } from "@/lib/rent-reminders";
import { PageHeader, SectionTitle } from "@/components/ui";
import { ConfirmSubmit, Submit } from "@/components/client";
import { repairCheck, runMaintenance } from "../actions";
import { clearTestDataNow } from "@/app/control-actions";
import { handoverPreview, keptAccounts } from "@/lib/handover";
import { Signature } from "@/components/Signature";

export const metadata = { title: "System health" };

export default async function SystemHealth() {
  const me = await requireSuperAdmin();
  const testing = provider === "sandbox";
  const wipe = testing ? await handoverPreview(await keptAccounts(me.id, false)) : null;
  const [checks, lastSweep, errors, emailed] = await Promise.all([
    runChecks(),
    db.marker.findFirst({ where: { key: { startsWith: "sweep:" } }, orderBy: { createdAt: "desc" } }),
    recentErrors(),
    remindersSentToday(),
  ]);
  const ds = await db.locationDataset.findFirst();
  const problems = checks.filter((c) => c.count > 0);
  const [office, withApp] = await Promise.all([db.user.count({ where: { role: "manager", status: "active" } }), db.authenticator.count({ where: { onAt: { not: null }, user: { status: "active" } } })]);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="System health" subtitle="Automatic checks that every balance, unit and job agrees with its records." />

      <div className={`card flex items-center gap-3 ${problems.length ? "border-gold-200 bg-gold-50/50" : "border-brand-100 bg-brand-50/60"}`}>
        {problems.length ? <ShieldAlert className="h-8 w-8 shrink-0 text-gold-600" /> : <CheckCircle2 className="h-8 w-8 shrink-0 text-brand-700" />}
        <div className="flex-1">
          <div className="font-semibold text-brand-950">{problems.length ? `${problems.length} check${problems.length > 1 ? "s need" : " needs"} attention` : "All records are consistent"}</div>
          <div className="text-xs text-stone-500">{checks.length} checks run just now · reminders &amp; rent last processed {lastSweep ? fmtDateTime(lastSweep.createdAt) : "never"}</div>
        </div>
        <form action={runMaintenance}><Submit className="btn-outline btn-sm" doneText="Done">Run now</Submit></form>
      </div>

      <div className="card mt-4 divide-y divide-stone-100 p-0">
        {checks.map((c) => (
          <div key={c.id} className="flex items-start gap-3 px-4 py-3">
            <span className={`mt-0.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-bold ${c.count ? "bg-gold-400 text-brand-950" : "bg-brand-50 text-brand-700"}`}>{c.count || "✓"}</span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-stone-800">{c.title}</div>
              <div className="text-xs text-stone-500">{c.why}</div>
              {c.samples.length > 0 && <ul className="mt-1 list-disc pl-4 text-xs text-stone-600">{c.samples.map((s, i) => <li key={i} className="break-words">{s}</li>)}</ul>}
            </div>
            {c.count > 0 && c.fixable && (
              <form action={repairCheck}><input type="hidden" name="check" value={c.id} /><ConfirmSubmit message="Repair these records from their source of truth?" className="btn-primary btn-sm">Fix</ConfirmSubmit></form>
            )}
            {c.count > 0 && !c.fixable && <span className="text-[12px] text-stone-400">Review by hand</span>}
          </div>
        ))}
      </div>

      <SectionTitle title="Errors in the last 7 days" />
      <div className="card divide-y divide-stone-100 p-0 text-sm">
        {errors.length === 0 && <p className="px-4 py-3 text-stone-500">None. If someone sees “Something went wrong”, it shows up here.</p>}
        {errors.map((e) => (
          <div key={e.key} className="flex items-start gap-3 px-4 py-3">
            <span className="mt-0.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-gold-400 px-1.5 text-[12px] font-bold text-brand-950" title="Times it happened">{e.count}</span>
            <div className="min-w-0"><div className="break-words font-medium text-stone-800">{e.message}</div><div className="break-words text-xs text-stone-500">{e.route} · last {fmtDateTime(e.lastAt)}{e.code ? ` · code ${e.code}` : ""}</div></div>
          </div>
        ))}
      </div>

      <SectionTitle title="Go-live settings" />
      <div className="card divide-y divide-stone-100 p-0 text-sm">
        {[
          { ok: provider === "flutterwave", title: "Mobile Money", good: "Live: real money through Flutterwave.", bad: "TEST MODE: no money moves and anyone signed in can approve their own payment. Set PAYMENT_PROVIDER=flutterwave before real tenants use it." },
          { ok: mailConfigured(), title: "Email (codes and receipts)", good: "Live: sign-up and password codes and receipts are sent by email.", bad: "Off: no codes or receipts are emailed, email addresses aren't checked at sign-up and “Forgot password” can't work. Set RESEND_API_KEY and MAIL_FROM." },
          { ok: mailConfigured(), title: "Rent reminders by email", good: `On: ${emailed} of up to ${reminderCap()} sent today. They stop there so sign-up codes and receipts still go out.`, bad: "Off until email is live. Reminders show in the app only." },
          { ok: true, title: "Office sign-in", good: `Office accounts sign out by themselves after ${IDLE_MINUTES} minutes unused. ${withApp} of ${office} also use an authenticator app (optional, in Profile).`, bad: "" },
          { ok: !!process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 32, title: "Sign-in secret", good: "Set.", bad: "AUTH_SECRET is missing or short. Set a long random value." },
          { ok: !!process.env.FLW_WEBHOOK_HASH || provider !== "flutterwave", title: "Payment confirmations", good: "Protected by the webhook secret.", bad: "FLW_WEBHOOK_HASH is missing, so Flutterwave can't confirm payments." },
        ].map((c) => (
          <div key={c.title} className="flex items-start gap-3 px-4 py-3">
            <span className={`mt-0.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-bold ${c.ok ? "bg-brand-50 text-brand-700" : "bg-gold-400 text-brand-950"}`}>{c.ok ? "✓" : "!"}</span>
            <div><div className="font-medium text-stone-800">{c.title}</div><div className="text-xs text-stone-500">{c.ok ? c.good : c.bad}</div></div>
          </div>
        ))}
      </div>

      {wipe && (
        <>
          <SectionTitle title="Clear test data" />
          <div className="card border-maroon-200 text-sm">
            <p className="text-stone-700">While payments are in test mode you can wipe everything entered for testing: <b>{wipe.people.length ? wipe.people.map((p) => `${p.n} ${p.role}${p.n === 1 ? "" : "s"}`).join(", ") : "no other accounts"}</b>, {wipe.properties} propert{wipe.properties === 1 ? "y" : "ies"}, {wipe.leases} lease{wipe.leases === 1 ? "" : "s"}, {wipe.payments} payment{wipe.payments === 1 ? "" : "s"}, {wipe.listings} sale listing{wipe.listings === 1 ? "" : "s"}, {wipe.bookings} booking{wipe.bookings === 1 ? "" : "s"}, plus repairs, documents, approvals, cash closes, messages and the activity history. Office accounts stay. Places, house plans and finished projects stay. <b>This cannot be undone</b>, so take a database backup first. Once real payments are switched on, this disappears.</p>
            <form action={clearTestDataNow} className="mt-3 space-y-2">
              <label className="flex items-center gap-2 text-stone-700"><input type="checkbox" name="officeToo" className="h-4 w-4" /> Also delete every other office account (only mine stays)</label>
              <input name="confirm" className="input w-60 py-2" placeholder="Type DELETE EVERYTHING" aria-label="Type DELETE EVERYTHING to confirm" autoComplete="off" required />
              <Signature reasonHint="e.g. testing finished, starting real data" />
              <ConfirmSubmit message="Delete all test accounts and records? This cannot be undone." className="btn-outline btn-sm text-maroon-600" fullScreen={{ title: "Clearing test data…", note: "This takes a few seconds. Don't close the page." }}>Clear test data</ConfirmSubmit>
            </form>
          </div>
        </>
      )}

      <SectionTitle title="Real-user speed" />
      <RealUserSpeed />

      <SectionTitle title="Location dataset" />
      <div className="card text-sm">
        {ds ? (
          <div className="space-y-1">
            <div className="font-semibold text-brand-950">Uganda administrative areas · v{ds.version} <span className="font-mono text-[12px] font-normal text-stone-400">{ds.checksum}</span></div>
            <div className="text-xs text-stone-600">{ds.source}</div>
            <div className="text-xs text-stone-500">Licence: {ds.licence} · source updated {ds.sourceUpdated} · loaded {fmtDateTime(ds.importedAt)}</div>
            <div className="text-xs text-stone-500">{Object.entries(ds.counts as Record<string, number>).map(([k, v]) => `${v.toLocaleString("en-UG")} ${k}`).join(" · ")}</div>
          </div>
        ) : <div className="text-maroon-600">Not loaded yet.</div>}
      </div>

      <SectionTitle title="Audit trail" />
      <Link href="/manager/activity" className="card block text-sm hover:bg-stone-50">Everything the office did, who did it and why, with the tamper check → <span className="link">Activity &amp; audit trail</span></Link>
    </div>
  );
}

/** What visitors' own phones report, since the server last restarted. The figure is the 75th percentile: most visits were this fast or faster. */
function RealUserSpeed() {
  const { metrics, slowest } = vitalsSummary();
  const fmt = (m: keyof typeof METRICS, v: number) => (METRICS[m].unit === "ms" ? `${(v / 1000).toFixed(v < 1000 ? 2 : 1)} s` : v.toFixed(2));
  if (!metrics.some((x) => x.count)) return <p className="card text-sm text-stone-500">No visits measured since the last restart yet.</p>;
  return (
    <div className="card space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {metrics.map(({ m, count, p75 }) => {
          const c = METRICS[m];
          const tone = p75 == null ? "text-stone-400" : p75 <= c.good ? "text-brand-700" : p75 <= c.poor ? "text-gold-700" : "text-maroon-600";
          return <div key={m}><div className="text-xs text-stone-500">{c.label}</div><div className={`text-lg font-bold ${tone}`}>{p75 == null ? "—" : fmt(m, p75)}</div><div className="text-[12px] text-stone-400">{count} visit{count === 1 ? "" : "s"}</div></div>;
        })}
      </div>
      {slowest.length > 0 && (
        <div className="border-t border-stone-100 pt-2">
          <div className="text-xs font-semibold text-stone-500">Slowest pages (main content visible)</div>
          {slowest.map((s) => <div key={s.page} className="flex justify-between gap-3 py-0.5"><span className="truncate text-stone-700">{s.page}</span><span className="shrink-0 text-stone-500">{fmt("LCP", s.p75)} · {s.count}</span></div>)}
        </div>
      )}
      <p className="text-[12px] text-stone-400">Green is good, gold needs work, red is poor. Most visits were this fast or faster. Resets when the server restarts.</p>
    </div>
  );
}
