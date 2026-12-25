import Link from "next/link";
import { Download } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { TenantImport } from "@/components/TenantImport";
import { emptyUnitCount, MAX_ROWS } from "@/lib/tenant-import";

export const metadata = { title: "Add tenants from Excel" };

export default async function ImportTenants() {
  await requireUser("manager");
  const empty = await emptyUnitCount();
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Add tenants from Excel" subtitle="Add people who already live in homes CasaVilla manages, many at once. Nothing is saved until you have checked it and signed." />
      <section className="card">
        <h2 className="h2">1. Get the sheet and fill it in</h2>
        {empty ? (
          <>
            <p className="mt-1 text-sm text-stone-600">It already lists your {empty} empty unit{empty === 1 ? "" : "s"} with the rent. Write each tenant&apos;s name, phone and the date to charge rent from. Leave a row empty if nobody lives there. Up to {MAX_ROWS} tenants at a time.</p>
            <a href="/manager/tenants/import/template" download className="btn-primary mt-3"><Download className="h-4 w-4" /> Download the sheet</a>
          </>
        ) : <p className="mt-1 text-sm text-stone-600">There are no empty units to put tenants in.</p>}
        <p className="mt-3 text-xs text-stone-500">Is a unit missing? <Link href="/manager/properties" className="link">Add it to its property</Link> first, and check that the landlord is approved. Then download the sheet again.</p>
      </section>
      <TenantImport />
    </div>
  );
}
