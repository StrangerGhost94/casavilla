import Link from "next/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { Empty, PageHeader } from "@/components/ui";
import { PropertyList } from "@/components/Portfolio";
import { noPhotos, toVerify } from "@/lib/queries";

/** "To verify": listed homes no one from CasaVilla has visited yet; "No photos": homes on offer without one (the dashboard links to both). */
export default async function ManagerProperties({ searchParams }: { searchParams: Promise<{ show?: string; landlord?: string }> }) {
  await requireUser("manager");
  const sp = await searchParams;
  const verify = sp.show === "verify", photos = sp.show === "photos";
  const done = photos && !(await db.property.count({ where: noPhotos() }));
  const owner = Number(sp.landlord) || undefined;
  return (
    <>
      <PageHeader title="All properties" actions={<Link href="/manager/properties/new" className="btn-primary">Add property for a landlord</Link>} />
      <div className="mb-4 flex gap-2">
        <Link href="/manager/properties" className={verify || photos ? "chip" : "chip-active"}>All</Link>
        <Link href="/manager/properties?show=verify" className={verify ? "chip-active" : "chip"}>To visit & verify</Link>
        <Link href="/manager/properties?show=photos" className={photos ? "chip-active" : "chip"}>No photos</Link>
      </div>
      {done ? <Empty title="Every home on offer has photos" /> : <PropertyList where={{ ...(owner ? { landlordId: owner } : {}), ...(verify ? toVerify() : photos ? noPhotos() : {}) }} base="/manager/properties" archived={!verify && !photos} />}
    </>
  );
}
