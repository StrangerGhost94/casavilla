import { Money } from "@/components/Money";
import { paidAhead } from "@/lib/billing";
import Link from "next/link";
import { Banknote, Building, ChevronRight, Smartphone } from "lucide-react";
import { db } from "@/db";
import { fmtDate, kampalaToday, ugx, ymd } from "@/lib/format";
import { Badge } from "./ui";
import { Submit } from "./client";
import { requestWaiver } from "@/app/approval-actions";
import { Signature } from "@/components/Signature";
import { EfrisBadge } from "./Efris";

const methodLabel: Record<string, string> = { mtn: "MTN MoMo", airtel: "Airtel Money", cash: "Cash", bank: "Bank" };
const MethodIcon = ({ m }: { m: string }) => {
  if (m === "mtn") return <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-yellow-300 text-[10px] font-extrabold text-black">MTN</span>;
  if (m === "airtel") return <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-600 text-white"><Smartphone className="h-4 w-4" /></span>;
  if (m === "bank") return <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Building className="h-4 w-4" /></span>;
  return <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Banknote className="h-4 w-4" /></span>;
};

/** Rent charges and payment history for one lease. */
/** `manage` lets office staff ask for part or all of an open charge to be waived (a second person approves). */
export async function Ledger({ leaseId, payHref, recordCash, manage }: { leaseId: number; payHref?: (chargeId: number) => string; recordCash?: React.ReactNode; manage?: boolean }) {
  const [cs, ps, lease] = await Promise.all([
    db.charge.findMany({ where: { leaseId }, orderBy: { dueDate: "desc" } }),
    db.payment.findMany({ where: { leaseId }, orderBy: { createdAt: "desc" }, include: { efris: { select: { id: true } }, charge: { select: { kind: true } } } }),
    db.lease.findUnique({ where: { id: leaseId }, select: { id: true, rent: true, credit: true, status: true, landlord: { select: { efrisProfile: true } } } }),
  ]);
  const ahead = lease ? await paidAhead(lease) : null;
  const efrisFrom = lease?.landlord.efrisProfile?.status === "registered" ? lease.landlord.efrisProfile.since : null;
  const efrisState = (p: (typeof ps)[number]) => (p.status !== "success" ? null : p.efris ? "done" : efrisFrom && p.charge.kind !== "deposit" && p.paidAt && p.paidAt >= efrisFrom ? "missing" : null);
  const today = kampalaToday();
  const owed = cs.reduce((s, c) => s + (c.amount - c.paid), 0);
  return (
    <div className="space-y-5">
      <div className="card p-0">
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <div className="h2">Charges</div>
          <div className="text-right text-xs text-stone-500">Balance <span className={`ml-1 text-sm font-bold ${owed > 0 ? "text-maroon-600" : "text-brand-700"}`}>{ugx(owed)}</span>
            {ahead && <div className="mt-0.5 font-semibold text-brand-700">Paid up to {ahead.label}{ahead.credit > 0 ? ` · ${ugx(ahead.credit)} ahead` : ""}</div>}</div>
        </div>
        <div className="divide-y divide-stone-100">
          {cs.map((c) => {
            const overdue = c.status !== "paid" && ymd(c.dueDate) < today;
            return (
              <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-stone-800">{c.description}</div>
                  <div className="text-xs text-stone-500">Due {fmtDate(c.dueDate)}{c.paid > 0 && c.status !== "paid" && <> · paid {ugx(c.paid)}</>}{c.waived > 0 && <> · {ugx(c.waived)} waived</>}</div>
                  {manage && c.status !== "paid" && (
                    <details className="mt-1">
                      <summary className="cursor-pointer list-none text-[12px] font-semibold text-brand-700">Ask to waive…</summary>
                      <form action={requestWaiver} className="mt-1.5 flex flex-wrap gap-1.5">
                        <input type="hidden" name="chargeId" value={c.id} />
                        <Money name="amount" min={1} max={c.amount - c.paid} defaultValue={c.amount - c.paid} className="input w-28 py-1.5" aria-label="Amount to waive" />
                        <Signature reasonHint="Why waive it?" />
                        <Submit className="btn-outline btn-sm">Send for approval</Submit>
                      </form>
                    </details>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold text-stone-800">{ugx(c.amount)}</div>
                  <Badge>{overdue ? "overdue" : c.status}</Badge>
                </div>
                {payHref && c.status !== "paid" && <Link href={payHref(c.id)} className="btn-primary btn-sm">Pay</Link>}
              </div>
            );
          })}
          {cs.length === 0 && <div className="px-4 py-4 text-sm text-stone-500">No charges yet.</div>}
        </div>
      </div>
      {recordCash}
      <div className="card p-0">
        <div className="h2 px-4 pb-2 pt-4">Payment history</div>
        <div className="divide-y divide-stone-100">
          {ps.map((p) => {
            const href = p.status === "success" ? `/receipts/${p.id}` : p.status === "pending" ? `/pay/${p.reference}` : null;
            const body = (
              <>
                <MethodIcon m={p.method} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-stone-800">{fmtDate(p.paidAt || p.createdAt)}</div>
                  <div className="truncate text-xs text-stone-500">{methodLabel[p.method] ?? p.method}{p.receiptNo && <> · {p.receiptNo}</>}</div>
                  <div className="mt-0.5 empty:hidden"><EfrisBadge state={efrisState(p)} /></div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold text-stone-800">{ugx(p.amount)}</div>
                  <Badge>{p.status === "success" ? "paid" : p.status}</Badge>
                </div>
                {href && <ChevronRight className="h-4 w-4 text-stone-400" />}
              </>
            );
            return href
              ? <Link key={p.id} href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">{body}</Link>
              : <div key={p.id} className="flex items-center gap-3 px-4 py-3">{body}</div>;
          })}
          {ps.length === 0 && <div className="px-4 py-4 text-sm text-stone-500">No payments yet.</div>}
        </div>
      </div>
    </div>
  );
}

export async function chargesSummary(leaseId: number) {
  const open = await db.charge.findMany({ where: { leaseId, status: { not: "paid" } }, orderBy: { dueDate: "asc" } });
  return { owed: open.reduce((s, c) => s + c.amount - c.paid, 0), next: open[0] };
}
