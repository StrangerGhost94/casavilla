import { Empty, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { noticesFor } from "@/lib/building-notices";
import { fmtDateTime } from "@/lib/format";
import { activeLease } from "../lib";

/** What the office told everyone in the tenant's building since they moved in. */
export default async function TenantNotices() {
  const u = await requireUser("tenant");
  const lease = await activeLease(u.id);
  const notices = lease ? await noticesFor(lease.l) : [];
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Building notices" subtitle={lease ? `From CasaVilla to everyone at ${lease.property}` : undefined} />
      {notices.length ? (
        <div className="card divide-y divide-stone-100 p-0">
          {notices.map((n) => (
            <div key={n.id} className="px-4 py-3">
              <p className="whitespace-pre-line break-words text-sm text-stone-800">{n.message}</p>
              <div className="mt-1 text-xs text-stone-500">{fmtDateTime(n.createdAt)}</div>
            </div>
          ))}
        </div>
      ) : <Empty title="No notices">When CasaVilla has news for your building, it appears here.</Empty>}
    </div>
  );
}
