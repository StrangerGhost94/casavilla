"use client";
import { useEffect, useMemo, useState } from "react";
import { Building2, ChevronLeft, ChevronRight, FileText, Home, MessageCircle, Phone, Receipt, Users, Wallet, Wrench } from "lucide-react";
import { safePath } from "@/lib/safe-next";
import { fmtDate, ugx } from "@/lib/format";
import { getSnapshot, outboxAll, type OutboxItem, type Saved } from "@/lib/offline-idb";
import type { LandlordSnapshot, Snapshot, TenantSnapshot } from "@/lib/offline-data";
import { queue } from "./Offline";

/**
 * The app without a connection (app/offline): a tenant's or landlord's own screens drawn from the data saved on
 * the phone (lib/offline-data.ts), with "updated …" so they know how fresh it is. Reached when a page can't load
 * offline (the service worker sends them here); goes back to the live app as soon as CasaVilla answers again.
 */
type View = string; // tenant: home | rent | receipt:<id> | repairs | report | lease · landlord: home | tenants | statement | properties

function startView(from: string): View {
  const m = from.match(/^\/receipts\/(\d+)/);
  if (m) return `receipt:${m[1]}`;
  if (from.startsWith("/tenant/rent") || from.startsWith("/tenant/pay")) return "rent";
  if (from.startsWith("/tenant/requests/new")) return "report";
  if (from.startsWith("/tenant/requests")) return "repairs";
  if (from.startsWith("/tenant/lease")) return "lease";
  if (from.startsWith("/landlord/tenants")) return "tenants";
  if (from.startsWith("/landlord/statements") || from.startsWith("/landlord/reports")) return "statement";
  if (from.startsWith("/landlord/properties")) return "properties";
  return "home";
}

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};

export function OfflineApp({ categories }: { categories: readonly string[] }) {
  const [saved, setSaved] = useState<Saved<Snapshot> | null | undefined>(undefined);
  const [from, setFrom] = useState("/");
  const [view, setView] = useState<View>("home");
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [back, setBack] = useState(false);

  useEffect(() => {
    const f = new URLSearchParams(location.search).get("from") || "/";
    const safe = safePath(f) || "/";
    setFrom(safe); setView(startView(safe));
    getSnapshot<Snapshot>().then(setSaved).catch(() => setSaved(null));
    const load = () => outboxAll().then(setOutbox).catch(() => {});
    load();
    let ch: BroadcastChannel | null = null;
    try { ch = new BroadcastChannel("cv-offline"); ch.onmessage = load; } catch {}
    // Back to the live app once CasaVilla actually answers.
    const check = () => fetch("/manifest.webmanifest", { cache: "no-store" }).then((r) => { if (r.ok) setBack(true); }).catch(() => {});
    const t = setInterval(check, 10000);
    window.addEventListener("online", check);
    return () => { clearInterval(t); ch?.close(); window.removeEventListener("online", check); };
  }, []);

  // Back online: return to where they were going, unless they're in the middle of writing a report.
  useEffect(() => { if (back && view !== "report") location.replace(from === "/offline" ? "/" : from); }, [back, view, from]);

  if (saved === undefined) return <div className="min-h-screen bg-cream" />;
  if (!saved) return <NothingSaved />;
  const d = saved.data;
  const goTo = (v: View) => { setView(v); window.scrollTo(0, 0); };

  return (
    <main className="min-h-screen bg-cream pb-[calc(5rem+env(safe-area-inset-bottom))]">
      <header className="bg-brand-950 px-4 pb-4 pt-[calc(env(safe-area-inset-top)+44px)] text-white">
        <div className="text-xs text-white/60">Saved on this phone · updated {ago(saved.savedAt)}</div>
        <h1 className="mt-0.5 text-lg font-semibold">{d.kind === "tenant" ? `Hello ${d.name.split(" ")[0]}` : "My portfolio"}</h1>
      </header>
      {back && view === "report" && (
        <div className="mx-4 mt-3 rounded-xl bg-brand-50 p-3 text-sm text-brand-800">You&apos;re back online. <a href={from} className="link font-semibold">Open the live app</a></div>
      )}
      <main className="mx-auto max-w-2xl px-4 py-4">
        {d.kind === "tenant" ? <TenantViews d={d} view={view} goTo={goTo} categories={categories} outbox={outbox} /> : <LandlordViews d={d} view={view} goTo={goTo} />}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-stone-200 bg-white px-2 pb-[calc(env(safe-area-inset-bottom)+6px)] pt-2 text-[11px] text-stone-500">
        {(d.kind === "tenant"
          ? [["home", "Home", Home], ["rent", "Rent", Wallet], ["repairs", "Repairs", Wrench], ["lease", "Lease", FileText]]
          : [["home", "Home", Home], ["tenants", "Tenants", Users], ["statement", "Statement", Receipt], ["properties", "Properties", Building2]]
        ).map(([v, label, Icon]) => {
          const on = view === v || (v === "rent" && view.startsWith("receipt:")) || (v === "repairs" && view === "report");
          const I = Icon as typeof Home;
          return (
            <button key={v as string} type="button" onClick={() => goTo(v as string)} className={`flex flex-col items-center gap-0.5 px-3 ${on ? "font-semibold text-brand-800" : ""}`}>
              <I className="h-5 w-5" />{label as string}
            </button>
          );
        })}
      </nav>
    </main>
  );
}

function NothingSaved() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-brand-950 px-6 text-center text-white">
      <h1 className="text-lg font-semibold">Nothing saved on this phone yet</h1>
      <p className="mt-2 max-w-xs text-sm text-white/70">Open CasaVilla once with a connection, signed in as a tenant or landlord. Your rent, receipts and repairs are then kept here for times without signal.</p>
      <button type="button" onClick={() => location.reload()} className="btn-gold mt-6">Try again</button>
    </main>
  );
}

const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => <div className={`card ${className}`}>{children}</div>;
const Row = ({ left, sub, right, onClick }: { left: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; onClick?: () => void }) => {
  const inner = (<><div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-stone-800">{left}</div>{sub && <div className="truncate text-xs text-stone-500">{sub}</div>}</div>{right}{onClick && <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />}</>);
  return onClick
    ? <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-stone-50">{inner}</button>
    : <div className="flex items-center gap-3 px-4 py-3">{inner}</div>;
};
const Title = ({ children }: { children: React.ReactNode }) => <h2 className="h2 mb-2 mt-5">{children}</h2>;
const STATUS: Record<string, string> = { open: "Reported", assigned: "Provider assigned", quoted: "Quote received", accepted: "Accepted", in_progress: "In progress", done: "Fixed", cancelled: "Cancelled" };

function Contact({ office }: { office: { name: string; phone: string } }) {
  const phone = office.phone.replace(/\D/g, "");
  return (
    <Card className="flex items-center gap-3 p-4">
      <div className="min-w-0 flex-1"><div className="text-[11px] text-stone-500">Your property manager</div><div className="truncate font-semibold text-brand-950">{office.name}</div></div>
      {/* A phone call works without data. */}
      <a href={`tel:+${phone}`} className="btn-outline btn-sm px-2.5" aria-label="Call CasaVilla"><Phone className="h-4 w-4" /></a>
      <a href={`https://wa.me/${phone}`} className="btn-outline btn-sm px-2.5" aria-label="WhatsApp CasaVilla"><MessageCircle className="h-4 w-4" /></a>
    </Card>
  );
}

/* ---------------------------------------------- Tenant ---------------------------------------------- */
function TenantViews({ d, view, goTo, categories, outbox }: { d: TenantSnapshot; view: View; goTo: (v: View) => void; categories: readonly string[]; outbox: OutboxItem[] }) {
  const pending = outbox.filter((o) => o.kind === "repair");
  if (view.startsWith("receipt:")) {
    const r = d.lease ? d.receipts.find((x) => x.id === Number(view.slice(8))) : undefined;
    return r ? <ReceiptPaper r={r} onBack={() => goTo("rent")} /> : <Missing onBack={() => goTo("rent")} what="This receipt isn't saved on the phone." />;
  }
  if (view === "report") return <ReportRepair categories={categories} onDone={() => goTo("repairs")} hasLease={!!d.lease} />;
  if (view === "repairs")
    return (
      <>
        {d.lease && <button type="button" onClick={() => goTo("report")} className="btn-primary w-full"><Wrench className="h-4 w-4" /> Report a repair</button>}
        {pending.length > 0 && (<><Title>Waiting to send</Title><Card className="divide-y divide-stone-100 p-0">{pending.map((o) => <Row key={o.key} left={o.title} sub={o.status === "failed" ? o.error : "Sends automatically when you're back online"} />)}</Card></>)}
        <Title>Your requests</Title>
        <Card className="divide-y divide-stone-100 p-0">
          {d.repairs.length === 0 && <div className="muted p-4">No repairs reported yet.</div>}
          {d.repairs.map((j) => <Row key={j.id} left={j.title} sub={`${STATUS[j.status] ?? j.status} · ${fmtDate(j.createdAt)}${j.priority === "urgent" ? " · Urgent" : ""}`} />)}
        </Card>
      </>
    );
  if (!d.lease) return (<><Card><div className="font-semibold text-brand-950">No active lease</div><p className="muted mt-1">Your rent and lease show here once you move in.</p></Card><div className="mt-4"><Contact office={d.office} /></div></>);
  const { lease, money } = d;
  if (view === "lease")
    return (
      <>
        <Card className="divide-y divide-stone-100 p-0">
          <Row left="Home" right={<span className="text-sm text-stone-600">{lease.property} · {lease.unit}</span>} />
          <Row left="Lease" right={<span className="text-sm text-stone-600">{fmtDate(lease.start)} – {fmtDate(lease.end)}</span>} />
          <Row left="Rent" right={<span className="text-sm font-semibold text-brand-950">{ugx(lease.rent)} / month</span>} />
          <Row left="Due day" right={<span className="text-sm text-stone-600">{lease.dueDay} of each month</span>} />
          <Row left="Deposit" right={<span className="text-sm text-stone-600">{ugx(lease.deposit)}</span>} />
          {lease.lateFeePct > 0 && <Row left="Late fee" right={<span className="text-sm text-stone-600">{lease.lateFeePct}%</span>} />}
        </Card>
        <p className="mt-3 text-xs text-stone-500">Your signed agreement and documents need a connection to open.</p>
        <div className="mt-4"><Contact office={d.office} /></div>
      </>
    );
  if (view === "rent")
    return (
      <>
        <div className={`rounded-2xl p-5 text-white shadow-card ${money.next?.overdue ? "bg-maroon-600" : "bg-brand-900"}`}>
          <div className="text-xs text-white/70">{money.owed > 0 ? "Balance due" : "Balance"}</div>
          <div className="text-2xl font-bold">{ugx(money.owed)}</div>
          <div className="mt-1 text-xs text-white/75">{money.next ? `${money.next.label} · ${money.next.overdue ? "was due" : "due"} ${fmtDate(money.next.due)}` : "All paid up"}</div>
          {money.owed > 0 && <div className="mt-3 rounded-xl bg-white/10 p-2.5 text-xs text-white/85">Paying needs a connection. You can pay as soon as you&apos;re back online.</div>}
        </div>
        {money.paidUpTo && <div className="mt-3 rounded-2xl bg-brand-50 p-4 text-sm text-brand-800">Your rent is paid up to <b>{money.paidUpTo}</b>.</div>}
        <Title>Receipts</Title>
        <Card className="divide-y divide-stone-100 p-0">
          {d.receipts.length === 0 && <div className="muted p-4">No receipts yet.</div>}
          {d.receipts.map((r) => <Row key={r.id} onClick={() => goTo(`receipt:${r.id}`)} left={r.lines[0]?.description ?? "Payment"} sub={`${r.receiptNo ?? ""} · ${fmtDate(r.paidAt)} · ${r.method}${r.status === "reversed" ? " · Reversed" : ""}`} right={<span className="text-sm font-semibold text-brand-700">{ugx(r.amount)}</span>} />)}
        </Card>
        <Title>Charges</Title>
        <Card className="divide-y divide-stone-100 p-0">
          {d.charges.map((c) => <Row key={c.id} left={c.label} sub={`Due ${fmtDate(c.due)}`} right={<div className="text-right"><div className="text-sm font-semibold text-stone-800">{ugx(c.amount)}</div><div className={`text-[11px] font-semibold ${c.status === "paid" ? "text-brand-700" : "text-maroon-600"}`}>{c.status === "paid" ? "Paid" : c.paid > 0 ? `Part paid ${ugx(c.paid)}` : "Unpaid"}</div></div>} />)}
        </Card>
      </>
    );
  return (
    <>
      <div className="rounded-3xl bg-brand-900 p-5 text-white shadow-card">
        <div className="text-sm font-semibold">{lease.property}</div>
        <div className="text-xs text-white/60">Unit {lease.unit}</div>
        <div className="mt-4 text-xs text-white/60">Monthly rent</div>
        <div className="text-2xl font-bold">{ugx(lease.rent)}</div>
        <div className="mt-1 text-sm text-white/80">{money.owed > 0 ? `${ugx(money.owed)} to pay${money.next ? ` · ${money.next.overdue ? "was due" : "due"} ${fmtDate(money.next.due)}` : ""}` : "Nothing to pay right now."}</div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => goTo("rent")} className="btn-gold btn-sm"><Receipt className="h-4 w-4" /> Receipts</button>
          <button type="button" onClick={() => goTo("report")} className="btn btn-sm border border-white/30 text-white"><Wrench className="h-4 w-4" /> Report issue</button>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Card className="p-4"><div className="text-base font-bold text-brand-950">{ugx(money.paidYear)}</div><div className="text-xs text-stone-500">Paid in {money.year}</div></Card>
        <Card className="p-4"><div className="text-base font-bold text-brand-950">{d.repairs.filter((j) => !["done", "cancelled"].includes(j.status)).length + pending.length}</div><div className="text-xs text-stone-500">Repairs in progress</div></Card>
      </div>
      <div className="mt-3"><Contact office={d.office} /></div>
    </>
  );
}

function ReceiptPaper({ r, onBack }: { r: Extract<TenantSnapshot, { receipts: unknown }>["receipts"][number]; onBack: () => void }) {
  return (
    <>
      <button type="button" onClick={onBack} className="btn-ghost mb-3"><ChevronLeft className="h-4 w-4" /> Rent & receipts</button>
      {/* Paper: stays light in dark mode, like the live receipt. */}
      <div className="cv-light rounded-2xl border border-stone-200 bg-white p-5 text-stone-800 shadow-sm">
        <div className="border-b-2 pb-4" style={{ borderColor: r.brand.accent }}>
          <div className="font-bold">{r.brand.name}</div>
          <div className="text-xs text-stone-500">{r.brand.address}</div>
          <div className="text-xs text-stone-500">{r.brand.phone}{r.brand.email ? ` · ${r.brand.email}` : ""}</div>
        </div>
        <div className="mt-4 text-xs font-semibold uppercase tracking-widest" style={{ color: r.brand.accent }}>Payment receipt</div>
        <div className="text-xl font-bold">{r.receiptNo}</div>
        <div className="text-xs text-stone-500">Paid {fmtDate(r.paidAt)}</div>
        <div className="mt-4 flex items-center justify-between rounded-2xl border-2 border-dashed p-3" style={{ borderColor: r.brand.accent }}>
          <div><div className="text-xs text-stone-500">Amount paid</div><div className="text-xl font-bold" style={{ color: r.brand.accent }}>{ugx(r.amount)}</div></div>
          <span className="-rotate-6 rounded-lg border-2 px-2.5 py-0.5 text-xs font-black uppercase tracking-[0.2em]" style={r.status === "reversed" ? { borderColor: "#9f1239", color: "#9f1239" } : { borderColor: r.brand.accent, color: r.brand.accent }}>{r.status === "reversed" ? "Reversed" : "Paid"}</span>
        </div>
        <dl className="mt-4 space-y-2 text-sm">
          <div><dt className="text-xs text-stone-500">Received from</dt><dd className="font-semibold">{r.tenant}</dd></div>
          <div><dt className="text-xs text-stone-500">Property</dt><dd className="font-semibold">{r.property} · {r.unit}</dd><dd className="text-xs text-stone-500">{r.address}</dd></div>
          <div><dt className="text-xs text-stone-500">Payment method</dt><dd className="font-semibold">{r.method}</dd></div>
        </dl>
        <table className="mt-4 w-full text-sm">
          <tbody>
            {r.lines.map((l, i) => <tr key={i} className="border-t border-stone-100"><td className="py-2">{l.description}<div className="text-xs text-stone-500">{l.period}</div></td><td className="py-2 text-right font-semibold">{ugx(l.amount)}</td></tr>)}
            {r.credit > 0 && <tr className="border-t border-stone-100"><td className="py-2">Paid ahead (credit)</td><td className="py-2 text-right font-semibold">{ugx(r.credit)}</td></tr>}
          </tbody>
        </table>
        <p className="mt-4 text-center text-[11px] text-stone-500">Saved copy. The full receipt and PDF open when you&apos;re back online.</p>
      </div>
    </>
  );
}

function ReportRepair({ categories, onDone, hasLease }: { categories: readonly string[]; onDone: () => void; hasLease: boolean }) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!hasLease) return <Card><div className="font-semibold text-brand-950">No active lease</div><p className="muted mt-1">You can report repairs once you move in.</p></Card>;
  if (saved)
    return (
      <Card className="text-center">
        <h2 className="h2">Saved on your phone</h2>
        <p className="muted mt-1">It will be sent to CasaVilla automatically as soon as you&apos;re back online.</p>
        <button type="button" onClick={onDone} className="btn-primary mt-4">See my repairs</button>
      </Card>
    );
  return (
    <form data-offline-ok className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      setBusy(true);
      try { await queue("repair", String(fd.get("title") ?? "").trim(), fd); setSaved(true); } finally { setBusy(false); }
    }}>
      <h2 className="h2">Report a repair</h2>
      <label className="block"><span className="label">What&apos;s the issue?</span>
        <select name="category" className="input" defaultValue={categories[1] ?? categories[0]}>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="block"><span className="label">How urgent?</span>
        <select name="priority" className="input" defaultValue="normal"><option value="low">When convenient</option><option value="normal">Normal</option><option value="urgent">Urgent (safety, no water or power)</option></select></label>
      <label className="block"><span className="label">Photo (optional)</span><input name="photo" type="file" accept="image/*" className="block w-full text-sm" /></label>
      <input name="title" required maxLength={120} className="input" placeholder="Short title, e.g. Kitchen tap is leaking" />
      <textarea name="description" required rows={4} maxLength={3000} className="input" placeholder="What, where, since when…" />
      <button type="submit" disabled={busy} className="btn-primary btn-lg w-full">{busy ? "Saving…" : "Save and send when online"}</button>
    </form>
  );
}

function Missing({ what, onBack }: { what: string; onBack: () => void }) {
  return <Card><p className="text-sm text-stone-600">{what}</p><button type="button" onClick={onBack} className="btn-outline btn-sm mt-3">Back</button></Card>;
}

/* --------------------------------------------- Landlord --------------------------------------------- */
function LandlordViews({ d, view, goTo }: { d: LandlordSnapshot; view: View; goTo: (v: View) => void }) {
  const [which, setWhich] = useState(0);
  const s = d.stats;
  const owing = useMemo(() => d.tenants.filter((t) => t.owed > 0), [d.tenants]);
  if (view === "tenants")
    return (
      <Card className="divide-y divide-stone-100 p-0">
        {d.tenants.length === 0 && <div className="muted p-4">No current tenants.</div>}
        {d.tenants.map((t) => <Row key={t.id} left={t.name} sub={`${t.property} · ${t.unit} · ${ugx(t.rent)}/mo`} right={<div className="text-right"><div className={`text-sm font-semibold ${t.overdue > 0 ? "text-maroon-600" : t.owed > 0 ? "text-stone-800" : "text-brand-700"}`}>{ugx(t.owed)}</div><div className="text-[11px] text-stone-500">{t.overdue > 0 ? "Overdue" : t.owed > 0 ? "Due" : "Paid up"}</div></div>} />)}
      </Card>
    );
  if (view === "statement") {
    const st = d.statements[which];
    return (
      <>
        <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-sm font-semibold">
          {d.statements.map((x, i) => <button key={x.month} type="button" onClick={() => setWhich(i)} className={`rounded-lg py-1.5 ${which === i ? "tab-on bg-white text-brand-950 shadow-sm" : "text-stone-500"}`}>{x.label}</button>)}
        </div>
        <Card className="divide-y divide-stone-100 p-0">
          <Row left="Rent and other income" right={<b className="text-sm">{ugx(st.income)}</b>} />
          <Row left={`CasaVilla commission (${st.commissionPct}%)`} right={<span className="text-sm">− {ugx(st.commission)}</span>} />
          <Row left="Expenses" right={<span className="text-sm">− {ugx(st.spent)}</span>} />
          <Row left="Your share" right={<b className="text-sm text-brand-700">{ugx(st.net)}</b>} />
          {st.deposits > 0 && <Row left="Deposits held for tenants" right={<span className="text-sm">{ugx(st.deposits)}</span>} />}
          <Row left="Arrears at month end" right={<span className="text-sm">{ugx(st.arrears)}</span>} />
        </Card>
        {st.byProperty.length > 1 && (<><Title>By property</Title><Card className="divide-y divide-stone-100 p-0">{st.byProperty.map((p) => <Row key={p.name} left={p.name} right={<span className="text-sm font-semibold">{ugx(p.amount)}</span>} />)}</Card></>)}
        <p className="mt-3 text-xs text-stone-500">The full statement and PDF open when you&apos;re back online.</p>
      </>
    );
  }
  if (view === "properties")
    return (
      <Card className="divide-y divide-stone-100 p-0">
        {d.properties.map((p) => <Row key={p.id} left={p.name} sub={p.location} right={<span className="text-xs text-stone-600">{p.occupied}/{p.units} let{p.stays ? ` · ${p.stays} stays` : ""}</span>} />)}
      </Card>
    );
  const occ = s.units ? Math.round((s.occupied / s.units) * 100) : 0;
  return (
    <>
      <div className="rounded-3xl bg-brand-900 p-5 text-white shadow-card">
        <div className="text-xs text-white/60">This month&apos;s rent paid</div>
        <div className="text-2xl font-bold">{ugx(s.due_month - Math.max(0, s.left_month))}</div>
        <div className="mt-1 text-xs text-white/70">of {ugx(s.due_month)} due · {ugx(Math.max(0, s.left_month))} still to come</div>
        <div className="mt-1 text-xs text-white/70">All money received this month: {ugx(s.collected)}</div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Card className="p-4"><div className={`text-base font-bold ${s.arrears ? "text-maroon-600" : "text-brand-950"}`}>{ugx(s.arrears)}</div><div className="text-xs text-stone-500">Overdue · {s.lateTenants} tenant{s.lateTenants === 1 ? "" : "s"}</div></Card>
        <Card className="p-4"><div className="text-base font-bold text-brand-950">{occ}% let</div><div className="text-xs text-stone-500">{s.occupied} of {s.units} units · {s.vacant} vacant</div></Card>
      </div>
      <Title>Money in</Title>
      <Card className="divide-y divide-stone-100 p-0">
        {d.recent.length === 0 && <div className="muted p-4">No payments yet.</div>}
        {d.recent.map((p) => <Row key={p.id} left={p.tenant} sub={`${p.label} · ${fmtDate(p.paidAt)} · ${p.method.toUpperCase()}`} right={<span className="text-sm font-semibold text-brand-700">{ugx(p.amount)}</span>} />)}
      </Card>
      {owing.length > 0 && (<><Title>Tenants who haven&apos;t paid</Title><Card className="divide-y divide-stone-100 p-0">{owing.slice(0, 6).map((t) => <Row key={t.id} left={t.name} sub={`${t.property} · ${t.unit}`} right={<span className={`text-sm font-semibold ${t.overdue > 0 ? "text-maroon-600" : "text-stone-800"}`}>{ugx(t.owed)}</span>} />)}</Card>{owing.length > 6 && <button type="button" onClick={() => goTo("tenants")} className="link mt-2 text-sm">See all tenants</button>}</>)}
      <div className="mt-4"><Contact office={d.office} /></div>
      <p className="mt-3 text-xs text-stone-500">Your CasaVilla code: <span className="font-mono font-semibold">{d.code}</span></p>
    </>
  );
}
