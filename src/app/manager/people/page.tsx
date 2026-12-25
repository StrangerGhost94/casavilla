import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { Avatar, PageHeader, Badge, Empty, Field } from "@/components/ui";
import { Submit } from "@/components/client";
import { createStaff } from "../actions";
import { Signature } from "@/components/Signature";

const roleName = (u: { role: string; superAdmin: boolean }) => (u.role === "manager" ? (u.superAdmin ? "Super admin" : "Staff") : u.role[0].toUpperCase() + u.role.slice(1));

export default async function People({ searchParams }: { searchParams: Promise<{ role?: string; status?: string; q?: string }> }) {
  const me = await requireUser("manager");
  const sp = await searchParams;
  const roles = ["tenant", "landlord", "agent", "provider", "manager"] as const;
  const statuses = ["pending", "active", "suspended"] as const;
  const role = roles.find((r) => r === sp.role);
  const status = statuses.find((s) => s === sp.status);
  const has = (field: "name" | "email" | "phone" | "businessName"): Prisma.UserWhereInput => ({ [field]: { contains: sp.q, mode: "insensitive" } });
  const list = await db.user.findMany({
    where: { role, status, ...(sp.q ? { OR: [has("name"), has("email"), has("phone"), has("businessName")] } : {}) },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 300,
  });
  const tab = (label: string, q: string) => {
    const active = `?${new URLSearchParams(Object.fromEntries(Object.entries({ role: sp.role, status: sp.status }).filter(([, v]) => v)) as Record<string, string>)}` === q || (q === "?" && !sp.role && !sp.status);
    return <Link href={`/manager/people${q}`} className={active ? "chip-active" : "chip"}>{label}</Link>;
  };
  return (
    <>
      <PageHeader title="People & approvals" subtitle="Approve landlords and providers before they go public. Suspend anyone who breaks the rules." />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:px-0 lg:pb-0">
        {tab("Everyone", "?")}{tab("Awaiting approval", "?status=pending")}{tab("Landlords", "?role=landlord")}{tab("Agents", "?role=agent")}{tab("Tenants", "?role=tenant")}{tab("Providers", "?role=provider")}{tab("Staff", "?role=manager")}
        </div>
        <form className="flex gap-2 lg:ml-auto">
          {sp.role && <input type="hidden" name="role" value={sp.role} />}
          <input name="q" defaultValue={sp.q} className="input" placeholder="Search name, email, phone" />
          <button className="btn-outline">Search</button>
        </form>
      </div>
      {!list.length && <Empty title={sp.q ? "Nobody matches that search" : status === "pending" ? "Nobody is waiting" : "Nobody here yet"} />}
      {/* Phones: a short row each. Their page has the rest. */}
      {list.length > 0 && <div className="card divide-y divide-stone-100 p-0 lg:hidden">
        {list.map((u) => (
          <Link key={u.id} href={`/manager/people/${u.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">
            <Avatar name={u.businessName || u.name} />
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 text-sm font-semibold text-stone-800">{u.businessName || u.name}</div>
              <div className="truncate text-xs text-stone-500">{roleName(u)} · {u.phone}</div>
            </div>
            {u.status === "pending" ? <span className="btn-primary btn-sm">Review</span> : u.status === "active" ? <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" aria-hidden /> : <Badge>{u.status}</Badge>}
          </Link>
        ))}
      </div>}
      {list.length > 0 && <div className="card hidden overflow-x-auto p-0 lg:block">
        <table className="table">
          <thead><tr><th>Name</th><th>Role</th><th>Contact</th><th>Joined</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id}>
                <td className="font-medium"><Link href={`/manager/people/${u.id}`} className="hover:underline">{u.businessName || u.name}</Link>{u.businessName && <div className="text-xs font-normal text-stone-500">{u.name}</div>}</td>
                <td className="capitalize">{roleName(u)}</td>
                <td>{u.phone}<div className="text-xs text-stone-500">{u.email ?? "No email yet"}</div></td>
                <td className="whitespace-nowrap">{fmtDate(u.createdAt)}</td>
                <td><Badge>{u.status}</Badge></td>
                <td>{u.id !== me.id && (
                  <div className="flex gap-1">
                    {<Link href={`/manager/people/${u.id}`} className={u.status === "pending" ? "btn-primary btn-sm" : "btn-ghost btn-sm"}>{u.status === "pending" ? (u.role === "agent" ? "Set commission & approve" : "Review & approve") : "Open"}</Link>}
                  </div>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      {me.superAdmin && <details className="card mt-6 max-w-2xl">
        <summary className="h2 cursor-pointer">Add a CasaVilla office account</summary>
        <p className="mt-2 text-sm text-stone-600">Staff do the daily work. A super admin can also add and suspend office accounts, approve landlords, change commission, waive charges and use the system tools, once another super admin approves it.</p>
        <form action={createStaff} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Name"><input name="name" className="input" required /></Field>
          <Field label="Phone"><input name="phone" inputMode="tel" className="input" required /></Field>
          <Field label="Email"><input name="email" type="email" className="input" required /></Field>
          <Field label="Temporary password"><input name="password" type="password" minLength={8} className="input" required /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="superAdmin" className="h-4 w-4" /> Ask for this account to be a super admin (it starts as staff until another super admin approves)</label>
          <div className="sm:col-span-2"><Signature reasonHint="e.g. new receptionist starting Monday" /></div>
          <div><Submit>Create account</Submit></div>
        </form>
      </details>}
    </>
  );
}
