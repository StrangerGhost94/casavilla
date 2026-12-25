import Link from "next/link";
import { LogIn, LogOut, ShieldAlert, UserPlus } from "lucide-react";
import { db } from "@/db";
import { fmtDateTime, kampalaStart, kampalaToday } from "@/lib/format";
import { roleLabel } from "@/lib/nav";
import { EVENT_LABEL, FAILED, METHOD_LABEL, SIGNUP_ROLES, signInWhere, signUpHow, signUpWhere, watchList, type SignInEvent, type SignInFilter, type SignUpFilter } from "@/lib/sign-ins";
import { Badge } from "./ui";

const PER_PAGE = 50;
type Links = { page: number; qs: (o: Record<string, string | undefined>) => string };
const ROLE_NAME: Record<(typeof SIGNUP_ROLES)[number], string> = { tenant: "Tenants", landlord: "Landlords", provider: "Service providers", agent: "Agents", manager: "Office" };

export function Pager({ page, total, qs }: Links & { total: number }) {
  if (total <= PER_PAGE) return null;
  return (
    <div className="flex justify-between">
      {page > 1 ? <Link href={qs({ page: String(page - 1) })} className="btn-outline btn-sm">← Newer</Link> : <span />}
      {page * PER_PAGE < total ? <Link href={qs({ page: String(page + 1) })} className="btn-outline btn-sm">Older →</Link> : <span />}
    </div>
  );
}
const Count = ({ total, page, one, many }: { total: number; page: number; one: string; many: string }) => (
  <div className="text-xs text-stone-500">{total.toLocaleString()} {total === 1 ? one : many}{total > PER_PAGE ? ` · page ${page} of ${Math.ceil(total / PER_PAGE)}` : ""}</div>
);
const Tile = ({ n, label, warn }: { n: number; label: string; warn?: boolean }) => (
  <div className="card p-3"><div className={`text-xl font-bold ${warn && n ? "text-maroon-600" : "text-brand-950"}`}>{n.toLocaleString()}</div><div className="text-[12px] text-stone-500">{label}</div></div>
);
const Dates = ({ from, to }: { from?: string; to?: string }) => <>
  <input name="from" type="date" defaultValue={from ?? ""} className="input py-2" aria-label="From" />
  <input name="to" type="date" defaultValue={to ?? ""} className="input py-2" aria-label="To" />
</>;
const Go = ({ href }: { href: string }) => (
  <div className="col-span-2 flex gap-2 sm:justify-end"><button className="btn-primary btn-sm">Show</button><a href={href} className="btn-outline btn-sm">Download Excel</a></div>
);

/** Everyone who has joined, newest first (super admins). */
export async function SignUps({ f, page, qs }: Links & { f: SignUpFilter }) {
  const where = signUpWhere(f), today = kampalaStart(kampalaToday());
  const since = (from: Date, role?: "pending") => db.user.count({ where: { role: { not: "caretaker" }, ...(role ? { status: "pending" } : { createdAt: { gte: from } }) } });
  const [rows, total, nToday, nWeek, nWaiting] = await Promise.all([
    db.user.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PER_PAGE, take: PER_PAGE, select: { id: true, name: true, businessName: true, role: true, superAdmin: true, status: true, phone: true, email: true, createdAt: true } }),
    db.user.count({ where }), since(today), since(new Date(today.getTime() - 6 * 86_400_000)), since(today, "pending"),
  ]);
  const how = await signUpHow(rows.map((r) => r.id));
  return (
    <>
      <div className="grid grid-cols-3 gap-2"><Tile n={nToday} label="Joined today" /><Tile n={nWeek} label="In the last 7 days" /><Tile n={nWaiting} label="Waiting for approval" /></div>
      <form className="card grid grid-cols-2 gap-2 text-sm sm:grid-cols-6">
        <input type="hidden" name="view" value="signups" />
        <select name="role" defaultValue={f.role ?? ""} className="input col-span-2 py-2" aria-label="Kind of account">
          <option value="">Everyone</option>{SIGNUP_ROLES.map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}
        </select>
        <input name="q" defaultValue={f.q ?? ""} placeholder="Name, phone or email" className="input col-span-2 py-2" aria-label="Search" />
        <Dates from={f.from} to={f.to} /><span className="hidden sm:col-span-4 sm:block" />
        <Go href={`/manager/activity/export${qs({ page: undefined })}`} />
      </form>
      <Count total={total} page={page} one="account" many="accounts" />
      <div className="card divide-y divide-stone-100 p-0">
        {rows.length === 0 && <div className="muted p-4">Nobody matches.</div>}
        {rows.map((u) => (
          <Link key={u.id} href={`/manager/people/${u.id}`} className="flex items-start gap-3 px-4 py-3 text-sm hover:bg-stone-50">
            <UserPlus className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2"><span className="break-words font-medium text-stone-800">{u.businessName || u.name}</span><span className="text-xs text-stone-500">{roleLabel(u)}</span><span className="ml-auto text-xs text-stone-500">{fmtDateTime(u.createdAt)}</span></span>
              <span className="block break-words text-xs text-stone-600">{u.phone}{u.email ? ` · ${u.email}` : ""}</span>
              {how.get(u.id) && <span className="block text-xs text-stone-500">{how.get(u.id)}</span>}
            </span>
            {u.status !== "active" && <Badge color={u.status === "pending" ? "gold" : "red"}>{u.status}</Badge>}
          </Link>
        ))}
      </div>
      <Pager page={page} total={total} qs={qs} />
    </>
  );
}

/** Who signed in and out, and wrong passwords. `mine`: an office member looking at their own. */
export async function SignIns({ f, page, qs, mine }: Links & { f: SignInFilter; mine: boolean }) {
  const where = signInWhere(f), day = { createdAt: { gte: new Date(Date.now() - 86_400_000) }, ...(mine ? { userId: f.userId } : {}) };
  const [rows, total, nIn, nFailed, people, watch, one] = await Promise.all([
    db.signIn.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PER_PAGE, take: PER_PAGE, include: { user: { select: { id: true, name: true, businessName: true, role: true, superAdmin: true } } } }),
    db.signIn.count({ where }),
    db.signIn.count({ where: { ...day, event: "in" } }), db.signIn.count({ where: { ...day, event: { in: FAILED } } }),
    db.signIn.groupBy({ by: ["userId"], where: { ...day, event: "in" } }).then((r) => r.length),
    mine ? [] : watchList(),
    !mine && f.userId ? db.user.findUnique({ where: { id: f.userId }, select: { name: true } }) : null,
  ]);
  return (
    <>
      <div className={`grid gap-2 ${mine ? "grid-cols-2" : "grid-cols-3"}`}><Tile n={nIn} label="Sign-ins, last 24 hours" />{!mine && <Tile n={people} label="People" />}<Tile n={nFailed} label="Failed tries" warn /></div>
      {watch.length > 0 && (
        <div className="card flex items-start gap-3 border-maroon-200 bg-maroon-50 text-sm">
          <ShieldAlert className="h-6 w-6 shrink-0 text-maroon-600" />
          <div><div className="font-semibold text-brand-950">Several wrong tries in the last 24 hours</div>
            <div className="mt-0.5 text-xs text-stone-600">They may have forgotten their password, or someone else may be trying to get in.</div>
            <div className="mt-2 flex flex-wrap gap-2">{watch.map((w) => <Link key={w.id} href={`?view=signins&who=${w.id}`} className="chip">{w.name} · {w.tries}</Link>)}</div></div>
        </div>
      )}
      <form className="card grid grid-cols-2 gap-2 text-sm sm:grid-cols-6">
        <input type="hidden" name="view" value="signins" />
        {!mine && <input name="q" defaultValue={f.q ?? ""} placeholder="Name, phone, email or device" className="input col-span-2 py-2" aria-label="Search" />}
        <Dates from={f.from} to={f.to} />
        <label className="flex items-center gap-1.5"><input type="checkbox" name="failed" value="1" defaultChecked={f.failed} className="h-4 w-4" /> Failed only</label>
        {!mine && <label className="flex items-center gap-1.5"><input type="checkbox" name="office" value="1" defaultChecked={f.office} className="h-4 w-4" /> Office only</label>}
        <span className="hidden sm:col-span-4 sm:block" />
        <Go href={`/manager/activity/export${qs({ page: undefined })}`} />
      </form>
      {one && <div className="flex items-center gap-2 text-sm">Only <b>{one.name}</b> <Link href="?view=signins" className="link text-xs">Show everyone</Link></div>}
      <Count total={total} page={page} one="entry" many="entries" />
      <div className="card divide-y divide-stone-100 p-0">
        {rows.length === 0 && <div className="muted p-4">Nothing here yet.</div>}
        {rows.map((r) => {
          const bad = FAILED.includes(r.event as SignInEvent), I = bad ? ShieldAlert : r.event === "out" ? LogOut : LogIn;
          return (
            <div key={r.id} className="flex items-start gap-3 px-4 py-3 text-sm">
              <I className={`mt-0.5 h-4 w-4 shrink-0 ${bad ? "text-maroon-600" : r.event === "out" ? "text-stone-400" : "text-brand-700"}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {r.user ? <Link href={`/manager/people/${r.user.id}`} className="break-words font-medium text-stone-800 hover:underline">{r.user.businessName || r.user.name}</Link> : <span className="font-medium text-stone-800">No matching account</span>}
                  {r.user && <span className="text-xs text-stone-500">{roleLabel(r.user)}</span>}
                  <span className="ml-auto text-xs text-stone-500">{fmtDateTime(r.createdAt)}</span>
                </div>
                <div className={`text-xs ${bad ? "font-medium text-maroon-600" : "text-stone-600"}`}>{EVENT_LABEL[r.event as SignInEvent]}{!bad && r.method ? ` ${METHOD_LABEL[r.method] ?? ""}` : ""}{r.tried ? ` · typed: ${r.tried}` : ""}</div>
                {(r.device || r.ip) && <div className="break-words text-[12px] text-stone-500">{[r.device, r.ip && `network ${r.ip}`].filter(Boolean).join(" · ")}</div>}
              </div>
            </div>
          );
        })}
      </div>
      <Pager page={page} total={total} qs={qs} />
      <p className="text-xs text-stone-500">Kept for one year. Someone who stays signed in on their phone appears once, on the day they signed in, not each time they open the app. People on the same mobile network can share a network address.</p>
    </>
  );
}
