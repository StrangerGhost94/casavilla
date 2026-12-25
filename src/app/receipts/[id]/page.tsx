import { BackLink } from "@/components/Back";
import { notFound } from "next/navigation";
import { Mail } from "lucide-react";
import { FileButton } from "@/components/FileButton";
import { homeFor, requireUser } from "@/lib/auth";
import { fmtDate, ugx } from "@/lib/format";
import { receiptData } from "@/lib/receipts";
import { testLine } from "@/lib/efris";
import { mailConfigured } from "@/lib/mail";
import { requestReversal } from "@/app/approval-actions";
import { Signature } from "@/components/Signature";
import { Logo } from "@/components/ui";
import { PrintButton, Submit } from "@/components/client";
import { emailMyReceipt } from "@/app/doc-actions";
import { EfrisOnReceipt } from "@/components/Efris";

export const metadata = { title: "Receipt" };

export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const r = await receiptData(Number((await params).id) || 0, me, true);
  const reversed = r?.p.status === "reversed";
  if (!r) notFound();
  const accent = r.brand.accentColor;
  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="sr-only">Receipt {r.p.receiptNo}</h1>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <BackLink href={homeFor(me.role)} className="btn-ghost">← Back</BackLink>
        <div className="flex flex-wrap gap-2">
          {!reversed && <FileButton href={`/receipts/${r.p.id}/pdf`} name={`CasaVilla-receipt-${r.p.receiptNo}.pdf`} className="btn-primary">Download PDF</FileButton>}
          <PrintButton />
        </div>
      </div>
      {reversed && <div className="mb-3 rounded-xl bg-maroon-600 px-4 py-2.5 text-center text-sm font-bold text-white">This payment was reversed. This receipt is no longer valid.</div>}
      {me.role === "manager" && !reversed && ["cash", "bank"].includes(r.p.method) && (
        <details className="no-print card mb-3 text-sm">
          <summary className="cursor-pointer font-semibold text-maroon-600">Recorded by mistake? Ask to reverse it</summary>
          <form action={requestReversal} className="mt-3 space-y-2">
            <input type="hidden" name="id" value={r.p.id} />
            <p className="text-xs text-stone-500">A super admin (not you) must approve. The charges it paid will be owed again and the tenant is told.</p>
            <Signature reasonHint="What went wrong? e.g. recorded twice" />
            <Submit className="btn-outline btn-sm border-maroon-200 text-maroon-600">Send for approval</Submit>
          </form>
        </details>
      )}
      {r.efris?.test && <div className="mb-3 rounded-xl bg-maroon-600 px-4 py-2.5 text-center text-sm font-bold text-white">{testLine(r.efris)}</div>}
      <div className="cv-light rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8 print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 pb-5" style={{ borderColor: accent }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {r.brand.logoFileId ? <img src={`/api/files/${r.brand.logoFileId}`} alt={r.brand.displayName} className="h-14 w-auto" /> : <Logo size="md" />}
          <div className="text-right text-xs text-stone-500">
            <div className="text-sm font-semibold text-stone-800">{r.brand.displayName}</div>
            {r.brand.address && <div>{r.brand.address}</div>}{r.brand.phone && <div>{r.brand.phone}</div>}{r.brand.email && <div>{r.brand.email}</div>}
            {r.brand.tin && <div>TIN: {r.brand.tin}</div>}
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-widest" style={{ color: accent }}>{r.efris ? `${r.efris.test ? "TEST · " : ""}${r.efris.kind === "invoice" ? "EFRIS e-invoice" : "EFRIS e-receipt"}` : "Payment receipt"}</div>
            <div className="text-2xl font-bold">{r.efris ? <span className="font-mono text-xl">FDN {r.efris.fdn}</span> : r.p.receiptNo}</div>
            {r.efris && <div className="mt-0.5 text-xs text-stone-500">CasaVilla receipt {r.p.receiptNo}</div>}
          </div>
          <div className="text-sm sm:text-right"><div className="text-stone-500">Date paid</div><div className="font-semibold">{fmtDate(r.p.paidAt)}</div></div>
        </div>
        {/* The one number people look for, stamped paid */}
        <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed p-4" style={{ borderColor: accent }}>
          <div><div className="text-xs text-stone-500">Amount paid</div><div className="whitespace-nowrap text-2xl font-bold" style={{ color: accent }}>{ugx(r.p.amount)}</div></div>
          <span className="-rotate-6 rounded-lg border-2 px-3 py-1 text-sm font-black uppercase tracking-[0.2em]" style={reversed ? { borderColor: "#9f1239", color: "#9f1239" } : { borderColor: accent, color: accent }}>{reversed ? "Reversed" : "Paid"}</span>
        </div>
        <dl className="mt-6 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div><dt className="text-stone-500">Received from</dt><dd className="font-semibold">{r.tenant.name}</dd><dd className="text-stone-500">{r.tenant.phone}</dd></div>
          <div><dt className="text-stone-500">Property</dt><dd className="font-semibold">{r.property} · {r.unit}</dd><dd className="text-stone-500">{r.address}</dd></div>
          {/* Owners stay anonymous: tenants see CasaVilla as managing agent. (EFRIS, on hold, must name the registered seller.) */}
          {r.efris ? <div><dt className="text-stone-500">Seller (landlord)</dt><dd className="font-semibold">{r.landlord.name}</dd>{r.efris.tin && <dd className="text-stone-500">TIN {r.efris.tin} · issued by CasaVilla on the landlord&apos;s behalf</dd>}</div>
            : <div><dt className="text-stone-500">Received by</dt><dd className="font-semibold">CasaVilla Property Management</dd><dd className="text-stone-500">Managing agent for the owner</dd></div>}
          <div><dt className="text-stone-500">Payment method</dt><dd className="font-semibold">{r.method}</dd><dd className="break-all text-stone-500">Ref: {r.p.reference}</dd></div>
        </dl>
        <div className="mt-6 overflow-hidden rounded-xl border border-stone-200">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-xs text-stone-500"><tr><th className="px-3 py-2 text-left font-semibold">Description</th><th className="hidden px-3 py-2 text-left font-semibold sm:table-cell">Period</th><th className="px-3 py-2 text-right font-semibold">Amount</th></tr></thead>
            <tbody>
              {r.lines.map((l, i) => <tr key={i} className="border-t border-stone-100"><td className="px-3 py-2">{l.description}<div className="text-xs text-stone-500 sm:hidden">{l.period}</div></td><td className="hidden px-3 py-2 text-stone-500 sm:table-cell">{l.period}</td><td className="whitespace-nowrap px-3 py-2 text-right">{ugx(l.amount)}</td></tr>)}
              {r.credit > 0 && <tr className="border-t border-stone-100"><td className="hidden sm:table-cell" /><td className="px-3 py-2">Kept as credit for upcoming rent</td><td className="whitespace-nowrap px-3 py-2 text-right">{ugx(r.credit)}</td></tr>}
            </tbody>
            <tfoot>
              <tr className="border-t border-stone-200"><td className="hidden sm:table-cell" /><td className="px-3 pt-3 text-right font-semibold">Total paid</td><td className="whitespace-nowrap px-3 pt-3 text-right text-base font-bold sm:text-lg" style={{ color: accent }}>{ugx(r.p.amount)}</td></tr>
              <tr><td className="hidden sm:table-cell" /><td className="px-3 pb-3 text-right text-stone-500">Balance still owed</td><td className="whitespace-nowrap px-3 pb-3 text-right text-stone-500">{ugx(r.balance)}</td></tr>
            </tfoot>
          </table>
        </div>
        <EfrisOnReceipt paymentId={r.p.id} landlordId={r.landlord.id} paidAt={r.p.paidAt} chargeKind={r.p.charge.kind} canManage={me.role === "manager" || me.id === r.landlord.id} />
        {r.brand.footerNote && <p className="mt-6 text-sm italic text-stone-600">{r.brand.footerNote}</p>}
        <div className="mt-8 w-56 border-t border-stone-800 pt-1 text-xs text-stone-500">{r.brand.signatoryTitle || `For ${r.brand.displayName}`}{r.brand.signatory && <div className="font-semibold text-stone-800">{r.brand.signatory}</div>}</div>
        <p className="mt-6 text-center text-[12px] text-stone-500">Issued electronically in line with section 25 of the Landlord and Tenant Act, 2022.{r.brand.showCasaVilla && " Generated by CasaVilla Property Management."}</p>
      </div>
      {me.id === r.tenant.id && (
        <form action={emailMyReceipt} className="no-print mt-4 flex items-center justify-between gap-3 rounded-2xl bg-white p-4 text-sm shadow-card">
          <input type="hidden" name="id" value={r.p.id} />
          <span className="flex min-w-0 items-center gap-2 text-stone-600"><Mail className="h-4 w-4 shrink-0 text-brand-700" /> {mailConfigured() ? `Send a copy to ${me.email}` : `Email a copy to ${me.email} (sent once email is switched on)`}</span>
          <Submit className="btn-outline btn-sm" doneText="Queued">Email me</Submit>
        </form>
      )}
    </main>
  );
}
