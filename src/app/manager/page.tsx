import Link from "next/link";
import { AlertTriangle, Building2, ChevronRight, Plus, Send, Wallet } from "lucide-react";
import { CollectedCard, DashHeader, Fold, MiniStat, TodoList } from "@/components/Dashboard";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { ensureChargesFor } from "@/lib/billing";
import { fmtDate, ugx } from "@/lib/format";
import { Avatar } from "@/components/ui";
import { TenantsTable } from "@/components/Portfolio";
import { officeTodos } from "@/lib/office-todos";
import { telegramConfigured } from "@/lib/telegram";
import { portfolioStats } from "@/lib/portfolio-stats";
import { JobList } from "@/components/Jobs";
import { SmartPanel } from "@/components/Insights";
import { AreaReport } from "@/components/AreaReport";
import { chargeLabel } from "@/lib/rules";

export default async function ManagerHome() {
  const me = await requireUser("manager");
  await ensureChargesFor("all");
  const s = await portfolioStats();
  const [todos, unassigned, recentRaw, telegram] = await Promise.all([
    officeTodos(me),
    db.job.count({ where: { providerId: null, status: { notIn: ["done", "cancelled"] } } }),
    db.payment.findMany({ where: { status: "success" }, orderBy: { paidAt: "desc" }, take: 6, include: { tenant: { select: { name: true } }, charge: { select: { kind: true, period: true } } } }),
    telegramConfigured() ? db.telegramLink.findUnique({ where: { userId: me.id }, select: { chatId: true } }).then((l) => (l?.chatId ? "on" : "off")) : "on",
  ]);
  const occupancy = s.units ? Math.round((s.occupied / s.units) * 100) : 0;
  return (
    <div className="mx-auto max-w-5xl">
      <DashHeader title="Portfolio overview">
        {/* One main action, named by what it achieves: the overdue money first, otherwise growing the portfolio. */}
        {s.arrears > 0
          ? <Link href="/manager/tenants?show=overdue" className="btn-primary btn-sm"><Wallet className="h-4 w-4" /> Chase {ugx(s.arrears)} overdue</Link>
          : <Link href="/manager/properties/new" className="btn-primary btn-sm"><Plus className="h-4 w-4" /> Add a property</Link>}
        {s.arrears > 0 && <Link href="/manager/properties/new" className="btn-outline btn-sm"><Plus className="h-4 w-4" /> Add a property</Link>}
      </DashHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CollectedCard href="/manager/payments" stats={s} />
        <MiniStat href="/manager/tenants" tone="red" icon={<AlertTriangle className="h-[18px] w-[18px]" />} value={ugx(s.arrears)} label={`Overdue · ${s.lateTenants} tenant${s.lateTenants === 1 ? "" : "s"}`} />
        <MiniStat href="/manager/properties" icon={<Building2 className="h-[18px] w-[18px]" />} value={`${occupancy}% let`} label={`${s.occupied} of ${s.units} units · ${s.vacant} vacant`} hint={`${s.properties} propert${s.properties === 1 ? "y" : "ies"}${s.stays ? ` · ${s.stays} short stay${s.stays === 1 ? "" : "s"}` : ""}`} />
      </div>

      <TodoList rows={todos} />
      {telegram === "off" && (
        <Link href="/profile?open=telegram" className="mt-3 flex items-center gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white"><Send className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-brand-950">Get your to-do list on Telegram</span><span className="block text-xs text-stone-600">Connect it once. New things to do reach you there within minutes.</span></span>
          <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
        </Link>
      )}
      <Fold title="Tenants behind on rent" hint={s.lateTenants ? `${s.lateTenants} tenant${s.lateTenants === 1 ? "" : "s"} · ${ugx(s.arrears)}` : "Nobody is behind"} href="/manager/tenants?show=overdue">
        <TenantsTable where={{ status: "active" }} only="overdue" base="/manager/tenants" />
      </Fold>
      <Fold title="Latest payments" hint={recentRaw.length ? `${recentRaw[0].tenant.name} · ${ugx(recentRaw[0].amount)} · ${fmtDate(recentRaw[0].paidAt)}` : "None yet"} href="/manager/payments">
        <div className="divide-y divide-stone-100">
          {recentRaw.length === 0 && <div className="muted p-2">No payments yet.</div>}
          {recentRaw.map((p) => (
            <Link key={p.id} href={`/receipts/${p.id}`} className="flex items-center gap-3 px-1 py-2.5 text-sm hover:bg-stone-50">
              <Avatar name={p.tenant.name} className="h-9 w-9 text-xs" />
              <div className="min-w-0 flex-1"><div className="truncate font-medium text-stone-800">{p.tenant.name}</div><div className="truncate text-xs text-stone-500">{chargeLabel(p.charge.kind, p.charge.period)} · {fmtDate(p.paidAt)} · <span className="uppercase">{p.method}</span></div></div>
              <div className="font-semibold text-brand-700">{ugx(p.amount)}</div>
            </Link>
          ))}
        </div>
      </Fold>
      <Fold title="Repairs with no provider" hint={unassigned ? `${unassigned} waiting` : "Every open job has a provider"} href="/manager/jobs">
        <JobList where={{ providerId: null, status: { notIn: ["done", "cancelled"] } }} base="/manager/jobs" empty="Every open job has a provider" />
      </Fold>
      <Fold title="Insights" hint="Rents, demand and what to do next">
        <SmartPanel base="/manager" />
      </Fold>
      <Fold title="By district" hint="Occupancy and rent by area" href="/manager/areas">
        <AreaReport by="district" base="/manager/areas" limit={6} />
      </Fold>
    </div>
  );
}
