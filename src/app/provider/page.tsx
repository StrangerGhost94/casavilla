import Link from "next/link";
import { BadgeCheck, ChevronRight, Clock, Eye, Package, Send, ShoppingBag, Star, Wrench } from "lucide-react";
import { providerStats } from "@/lib/insights";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { pushPublicKey } from "@/lib/push";
import { telegramConfigured, telegramFor } from "@/lib/telegram";
import { PushToggle } from "@/components/PushToggle";
import { ugx } from "@/lib/format";
import { Avatar, SectionTitle, Stat } from "@/components/ui";
import { JobList } from "@/components/Jobs";

export default async function ProviderHome() {
  const u = await requireUser("provider");
  const telegramOn = !!(await db.telegramLink.findUnique({ where: { userId: u.id }, select: { chatId: true } }))?.chatId;
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const count = (statuses: string[]) => db.job.count({ where: { providerId: u.id, status: { in: statuses } } });
  const [newJobs, active, done, svcs, weekJobs, weekOrders, openOrders] = await Promise.all([
    count(["assigned"]), count(["accepted", "quoted", "in_progress"]), count(["done"]),
    db.service.findMany({ where: { providerId: u.id, active: true }, select: { category: true } }),
    db.job.aggregate({ _sum: { quote: true }, _count: true, where: { providerId: u.id, status: "done", completedAt: { gte: weekAgo } } }),
    db.order.aggregate({ _sum: { total: true }, where: { providerId: u.id, status: "delivered", createdAt: { gte: weekAgo } } }),
    db.order.aggregate({ _count: true, _sum: { total: true }, where: { providerId: u.id, status: { in: ["placed", "confirmed"] } } }),
  ]);
  const categories = [...new Set(svcs.map((s) => s.category))];
  const st = (await providerStats([u.id])).get(u.id);
  const completion = st && st.done + st.cancelled > 0 ? Math.round((st.done / (st.done + st.cancelled)) * 100) : null;
  const earnings = (weekJobs._sum.quote ?? 0) + (weekOrders._sum.total ?? 0);
  return (
    <div className="mx-auto max-w-3xl">
      <div className="card flex items-center gap-4">
        <Avatar name={u.businessName || u.name} className="h-14 w-14 text-base ring-4 ring-gold-100" />
        <div className="min-w-0">
          <div className="truncate font-semibold text-brand-950">{u.businessName || u.name}</div>
          <div className="truncate text-xs text-stone-500">{categories.length ? categories.join(" · ") : "No services listed yet"}</div>
          {u.status === "active"
            ? <span className="pill mt-1 bg-brand-50 text-brand-700"><BadgeCheck className="h-3.5 w-3.5" /> Verified</span>
            : <span className="pill mt-1 bg-gold-50 text-gold-700"><Clock className="h-3.5 w-3.5" /> Awaiting approval</span>}
          {st?.rating && <span className="pill ml-1.5 mt-1 bg-gold-50 text-gold-700"><Star className="h-3.5 w-3.5 fill-gold-400 text-gold-400" /> {st.rating} · {st.ratings} review{st.ratings > 1 ? "s" : ""}</span>}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {([["/provider/services#add", "Add service", Wrench], ["/provider/products", "Add item", Package], ["/provider/orders", "Orders", ShoppingBag], [`/services/${u.id}`, "Public profile", Eye]] as const).map(([href, label, I]) => (
          <Link key={label} href={href} className="flex flex-col items-center gap-1.5 rounded-2xl border border-stone-200/70 bg-white py-3 text-[12px] font-medium text-stone-700 shadow-card transition hover:-translate-y-0.5 hover:border-brand-200">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><I className="h-[18px] w-[18px]" /></span>{label}
          </Link>
        ))}
      </div>

      {/* A quick answer wins the job, so ask them to turn alerts on until they have. */}
      <div className="mt-3 empty:hidden"><PushToggle publicKey={pushPublicKey()} variant="card" text="New bookings, orders and job updates pop up on this phone, even when the app is closed." /></div>
      {telegramFor(u) && telegramConfigured() && !telegramOn && (
        <Link href="/profile?open=telegram" className="mt-3 flex items-center gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white"><Send className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-brand-950">Get bookings on Telegram</span><span className="block text-xs text-stone-600">Connect it once and every new booking reaches you there too.</span></span>
          <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
        </Link>
      )}

      {svcs.length === 0 && (
        <div className="mt-4 rounded-2xl border border-brand-100 bg-brand-50 p-4 text-sm text-brand-900">
          Start by listing what you do — cleaning, plumbing, pest control… <Link href="/provider/services" className="link">Add your services →</Link>
        </div>
      )}

      <div className="mt-4 overflow-hidden rounded-2xl bg-brand-900 p-5 text-white shadow-card">
        <div className="text-xs text-white/70">Earnings this week</div>
        <div className="mt-0.5 text-2xl font-bold">{ugx(earnings)}</div>
        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-center text-xs">
          <div><div className="text-lg font-semibold text-gold-300">{weekJobs._count}</div><div className="text-white/60">Jobs this week</div></div>
          <div><div className="text-lg font-semibold text-gold-300">{done}</div><div className="text-white/60">Completed</div></div>
          <div><div className="text-lg font-semibold text-gold-300">{openOrders._count}</div><div className="text-white/60">Open orders</div></div>
        </div>
      </div>

      {completion != null && (
        <p className="mt-3 rounded-xl bg-white px-4 py-2.5 text-xs text-stone-600 shadow-card">
          You finish <b className="text-brand-800">{completion}%</b> of the jobs you take on. Higher ratings and completion put you at the top when landlords and CasaVilla pick a provider.
        </p>
      )}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Stat label="Waiting for your answer" value={newJobs} href="/provider/jobs" />
        <Stat label="In progress" value={active} href="/provider/jobs" />
      </div>

      {/* New jobs first: a quick answer is what keeps a provider at the top of the list */}
      {newJobs > 0 && (
        <>
          <SectionTitle title={`New job${newJobs > 1 ? "s" : ""} — accept or decline`} href="/provider/jobs" />
          <p className="-mt-1 mb-2 text-xs text-stone-500">Open a job to accept it (you can add a quote) or decline it. Urgent jobs are at the top.</p>
          <JobList where={{ providerId: u.id, status: "assigned" }} base="/provider/jobs" urgentFirst empty={null} />
        </>
      )}

      <SectionTitle title="Your active jobs" href="/provider/jobs" />
      <JobList where={{ providerId: u.id, status: { in: ["accepted", "quoted", "in_progress"] } }} base="/provider/jobs" urgentFirst empty="No active jobs right now" />
      {(openOrders._sum.total ?? 0) > 0 && <p className="mt-3 text-xs text-stone-500">Open shop orders worth {ugx(openOrders._sum.total)} — <Link href="/provider/orders" className="link">view orders</Link></p>}
    </div>
  );
}
