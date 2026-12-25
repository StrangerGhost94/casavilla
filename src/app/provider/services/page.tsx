import { BUILD_CATEGORIES, CASAVILLA_ONLY, db, SERVICE_CATEGORIES } from "@/db";
import { requireUser } from "@/lib/auth";
import { ugx } from "@/lib/format";
import { PageHeader, Badge } from "@/components/ui";
import { Submit } from "@/components/client";
import { ServiceForm } from "@/components/ServiceForm";
import { hasPrices, type Pricing } from "@/lib/service-pricing";
import { toggleService } from "../actions";

const GROUPS = [{ label: "Repairs & upkeep", items: [...SERVICE_CATEGORIES] }, { label: "Fit-out", items: [...BUILD_CATEGORIES] }];

export default async function ProviderServices() {
  const u = await requireUser("provider");
  const list = await db.service.findMany({ where: { providerId: u.id }, orderBy: { category: "asc" } });
  return (
    <>
      <PageHeader title="My services" subtitle="These appear in the CasaVilla directory and decide which repair jobs you're matched to." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {list.some((s) => s.active && !hasPrices(s.category, s.pricing as Pricing | null)) && <p className="rounded-2xl border border-gold-200 bg-gold-50/70 p-3.5 text-sm text-stone-700">Add your prices below. Customers can then book you at once and see you when they compare prices.</p>}
          {list.length === 0 && <div className="muted">No services yet.</div>}
          {list.map((s) => (
            <details key={s.id} className="card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div>
                  <div className="font-semibold">{s.title}</div>
                  <div className="text-sm text-stone-500">{s.category}{s.priceFrom != null && ` · from ${ugx(s.priceFrom)}`}</div>
                </div>
                <Badge color={s.active ? "green" : "gray"}>{s.active ? "active" : "hidden"}</Badge>
              </summary>
              {CASAVILLA_ONLY.includes(s.category) && (
                <p className="mt-3 rounded-xl bg-gold-50 p-3 text-xs text-gold-700">CasaVilla now offers {s.category.toLowerCase()} itself, so this service no longer shows in the directory. Choose another category below, or hide it.</p>
              )}
              <div className="mt-4 border-t border-stone-100 pt-4"><ServiceForm s={{ ...s, pricing: s.pricing as Pricing | null }} groups={GROUPS} /></div>
              <form action={toggleService} className="mt-2"><input type="hidden" name="id" value={s.id} /><Submit className="btn-outline btn-sm">{s.active ? "Hide from directory" : "Show in directory"}</Submit></form>
            </details>
          ))}
        </div>
        <div id="add" className="card h-fit scroll-mt-24">
          <div className="h2 mb-3">Add a service</div>
          <ServiceForm groups={GROUPS} />
        </div>
      </div>
    </>
  );
}
