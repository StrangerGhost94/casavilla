import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { Submit } from "@/components/client";
import { TenantsSections } from "@/components/Portfolio";
import { generateCharges } from "../actions";

export default async function ManagerTenants({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireUser("manager");
  return (
    <>
      <PageHeader title="Leases & rent" subtitle="Rent charges are raised automatically each month on the lease's due day."
        actions={<>
          <Link href="/manager/tenants/import" className="btn-primary"><FileSpreadsheet className="h-4 w-4" /> Add from Excel</Link>
          <form action={generateCharges}><Submit className="btn-outline">Refresh rent charges</Submit></form>
        </>} />
      <TenantsSections where={{}} base="/manager/tenants" show={(await searchParams).show} />
    </>
  );
}
