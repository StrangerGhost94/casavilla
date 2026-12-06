import Link from "next/link";
import { AlertTriangle, Building2, HardHat, MessageCircle, Receipt } from "lucide-react";
import { CollectedCard, DashHeader, Fold, MiniStat } from "@/components/Dashboard";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { ensureChargesFor } from "@/lib/billing";
import { fmtDate, ugx } from "@/lib/format";
import { chargeLabel } from "@/lib/rules";
import { Avatar, SectionTitle } from "@/components/ui";
import { portfolioStats, TenantsTable } from "@/components/Portfolio";
import { PushToggle } from "@/components/PushToggle";
import { pushPublicKey } from "@/lib/push";
import { MyBuildCard } from "@/components/MyBuildCard";
import { waLink } from "@/lib/social";
import { landlordCodeFor } from "@/lib/landlord-code";

/**
 * A landlord's view: money coming in, and who has and hasn't paid. CasaVilla's office does all the work
 * (tenants, repairs, viewings, listings), so there is nothing here to act on — only to read.
 */
export default async function LandlordHome() {
  const u = await requireUser("landlord");
  await ensureChargesFor("landlord", u.id);
  const s = await portfolioStats(u.id);
  const [vacant, rentRoll, recent] = await Promise.all([
    db.unit.count({ where: { status: "vacant", property: { landlordId: u.id, archivedAt: null } } }),
    db.lease.aggregate({ _sum: { rent: true }, where: { landlordId: u.id, status: "active" } }),
    db.payment.findMany({
      where: { status: "success", lease: { landlordId: u.id } }, orderBy: { paidAt: "desc" }, take: 6,
      include: { tenant: { select: { name: true } }, charge: { select: { kind: true, period: true } } },
    }),
  ]);
  const code = await landlordCodeFor(u.id);
  const occ = s.units ? Math.round((s.occupied / s.units) * 100) : 0;
  return (
    <div className="mx-auto max-w-5xl">
      <DashHeader title="My portfolio">
        <Link href="/landlord/statements" className="btn-primary btn-sm"><Receipt className="h-4 w-4" /> {new Date().toLocaleDateString("en-GB", { month: "long", timeZone: "Africa/Kampala" })} statement</Link>
        <a href={waLink(`Hello CasaVilla, this is ${u.name}.`)} className="btn-outline btn-sm"><MessageCircle className="h-4 w-4" /> Talk to CasaVilla</a>
      </DashHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CollectedCard href="/landlord/tenants" collected={s.collected} due={s.due_month} left={s.left_month} />
        <MiniStat href="/landlord/tenants?show=overdue" tone={s.arrears ? "red" : "green"} icon={<AlertTriangle className="h-[18px] w-[18px]" />} value={ugx(s.arrears)} label={`Overdue · ${s.lateTenants} tenant${s.lateTenants === 1 ? "" : "s"}`}
          hint={s.pastArrears > 0 ? `+ ${ugx(s.pastArrears)} from former tenants` : undefined} />
        <MiniStat href="/landlord/properties" icon={<Building2 className="h-[18px] w-[18px]" />} value={`${occ}% let`} label={`${s.occupied} of ${s.units} units · ${vacant} vacant`} hint={`Rent roll ${ugx(rentRoll._sum.rent ?? 0)} / month`} />
      </div>

      <div className="mt-3 empty:hidden"><PushToggle publicKey={pushPublicKey()} variant="card" text="Know the moment rent comes in, straight on this phone." /></div>

      {/* What matters first: who hasn't paid. Everything else folds into one line each. */}
      <SectionTitle title="Tenants who haven't paid" href="/landlord/tenants?show=owing" />
      <TenantsTable where={{ landlordId: u.id, status: "active" }} only="owing" base="/landlord/tenants" />

      <Fold title="Money in" hint={recent.length ? `${recent[0].tenant.name} · ${ugx(recent[0].amount)} · ${fmtDate(recent[0].paidAt)}` : "No payments yet"} href="/landlord/statements">
        <div className="divide-y divide-stone-100">
          {recent.length === 0 && <div className="muted p-2">No payments yet.</div>}
          {recent.map((p) => (
            <Link key={p.id} href={`/receipts/${p.id}`} className="flex items-center gap-3 px-1 py-2.5 text-sm hover:bg-stone-50">
              <Avatar name={p.tenant.name} className="h-9 w-9 text-xs" />
              <div className="min-w-0 flex-1"><div className="truncate font-medium text-stone-800">{p.tenant.name}</div><div className="truncate text-xs text-stone-500">{chargeLabel(p.charge.kind, p.charge.period)} · {fmtDate(p.paidAt)} · <span className="uppercase">{p.method}</span></div></div>
              <div className="font-semibold text-brand-700">{ugx(p.amount)}</div>
            </Link>
          ))}
        </div>
      </Fold>
      <Fold title="Build more units, or extend?" hint="CasaVilla designs, gets approval, builds, then lets and manages them" href="/build/start?kind=apartments">
        <p className="text-sm text-stone-600">CasaVilla designs, gets approval and builds — then lets and manages the new units for you.</p>
        <Link href="/build/start?kind=apartments" className="btn-primary btn-sm mt-3"><HardHat className="h-4 w-4" /> Start a build request</Link>
      </Fold>
      <MyBuildCard u={u} className="mt-3" />

      <p className="mt-6 text-xs text-stone-500">CasaVilla collects the rent, follows up late payers, handles repairs and finds new tenants. Questions? Talk to the CasaVilla office.</p>
      <p className="mt-2 text-xs text-stone-500">Your CasaVilla code: <span className="font-mono font-semibold tracking-wider text-brand-900">{code}</span>. Tenants already renting from you enter it to join the app, so your phone number stays private.</p>
    </div>
  );
}
