import Link from "next/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { KINDS, needsTwoDirectors, type Kind } from "@/lib/approvals";
import { Check, ChevronRight, IdCard } from "lucide-react";
import { Badge, PageHeader, SectionTitle } from "@/components/ui";
import { ConfirmSubmit, Submit } from "@/components/client";
import { Signature } from "@/components/Signature";
import { cancelRequest, decideRequest } from "@/app/approval-actions";

export const metadata = { title: "Approvals" };

const STATUS: Record<string, { label: string; color: "gold" | "green" | "red" | "gray" }> = {
  pending: { label: "Waiting", color: "gold" }, approved: { label: "Approved & done", color: "green" }, rejected: { label: "Turned down", color: "red" },
  cancelled: { label: "Withdrawn", color: "gray" }, failed: { label: "Approved, not done", color: "red" },
};

/** New landlords, new super admins, waivers, refunds and reversals need a second person: anyone in the office asks, a different super admin decides. */
export default async function Approvals() {
  const me = await requireUser("manager");
  const include = { requestedBy: { select: { name: true } }, decidedBy: { select: { name: true } } } as const;
  const [waiting, mine, decided, others] = await Promise.all([
    me.superAdmin ? db.approvalRequest.findMany({ where: { status: "pending", requestedById: { not: me.id } }, orderBy: { createdAt: "asc" }, include }) : [],
    db.approvalRequest.findMany({ where: { requestedById: me.id }, orderBy: { createdAt: "desc" }, take: 30, include }),
    me.superAdmin ? db.approvalRequest.findMany({ where: { status: { not: "pending" }, requestedById: { not: me.id } }, orderBy: { decidedAt: "desc" }, take: 30, include }) : [],
    me.superAdmin ? 0 : db.approvalRequest.count({ where: { status: "pending" } }),
  ]);
  // Who a new landlord or super admin is, so the second person can check them without leaving the page.
  const who = new Map((await db.user.findMany({ where: { id: { in: waiting.filter((r) => needsTwoDirectors(r.kind)).map((r) => r.entityId) } }, select: { id: true, name: true, businessName: true, phone: true, email: true, createdAt: true, idFileId: true, commissionPct: true } })).map((u) => [u.id, u]));
  const About = ({ r }: { r: (typeof mine)[number] }) => {
    const u = who.get(r.entityId);
    if (!u) return null;
    const steps = (r.payload as { checklist?: string[] }).checklist ?? [];
    return (
      <div className="mt-2.5 space-y-2.5 rounded-xl bg-stone-50 p-3">
        <div className="min-w-0 text-stone-700">
          <div className="font-semibold text-brand-950">{u.businessName ? `${u.businessName} · ${u.name}` : u.name}</div>
          <a href={`tel:${u.phone}`} className="link">{u.phone}</a><div className="break-words">{u.email}</div>
          <div className="text-xs text-stone-500">Joined {fmtDate(u.createdAt)}</div>
        </div>
        {r.kind === "landlord" && (u.idFileId
          ? <a href={`/api/files/${u.idFileId}`} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-white p-2.5 font-semibold text-brand-700"><IdCard className="h-5 w-5" /> <span className="flex-1">Open their ID</span><ChevronRight className="h-4 w-4 text-stone-400" /></a>
          : <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-stone-300 p-2.5 text-stone-600"><IdCard className="h-5 w-5" /> No photo of their ID was added</div>)}
        {steps.length > 0 && (
          <div>
            <div className="mb-1 text-xs font-semibold text-stone-500">Checked by {r.requestedBy.name}</div>
            <ul className="space-y-1">{steps.map((t) => <li key={t} className="flex items-start gap-2 text-stone-700"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" /> {t}</li>)}</ul>
          </div>
        )}
        {r.kind === "super_admin" && <p className="text-xs text-stone-600">Check that you know this person and that the email is theirs. They will be able to manage office accounts and approve money.</p>}
      </div>
    );
  };
  const Row = ({ r, children }: { r: (typeof mine)[number]; children?: React.ReactNode }) => (
    <div className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium text-stone-800">{r.summary}</span>
        <Badge color={STATUS[r.status]?.color ?? "gray"}>{STATUS[r.status]?.label ?? r.status}</Badge>
      </div>
      <div className="text-xs text-stone-500">{KINDS[r.kind as Kind] ?? r.kind} · asked by {r.requestedBy.name}, {fmtDateTime(r.createdAt)}</div>
      <div className="text-xs text-stone-700">Reason: {r.reason}</div>
      {needsTwoDirectors(r.kind) && <Link href={`/manager/people/${r.entityId}`} className="link text-xs">See their full page</Link>}
      {r.decidedBy && <div className="text-xs text-stone-500">{r.decidedBy.name}, {fmtDateTime(r.decidedAt)}{r.decisionNote ? `: ${r.decisionNote}` : ""}</div>}
      {children}
    </div>
  );
  return (
    <div className="mx-auto max-w-3xl space-y-2">
      <PageHeader title="Approvals" subtitle="New landlords and new super admins need two super admins to approve. Waivers, refunds and reversals: one person asks, a different super admin approves." />

      {others > 0 && <div className="card p-4 text-sm text-stone-700"><b className="text-brand-950">{others} request{others === 1 ? " is" : "s are"} waiting for a super admin.</b> Please remind them to open Approvals and sign.</div>}

      {me.superAdmin && (
        <section>
          <SectionTitle title={`Waiting for you${waiting.length ? ` · ${waiting.length}` : ""}`} />
          <div className="card divide-y divide-stone-100 p-0">
            {waiting.length === 0 && <div className="muted p-4">Nothing to approve.</div>}
            {waiting.map((r) => (
              <Row key={r.id} r={r}>
                <About r={r} />
                <div className="mt-2.5 space-y-2">
                  <form action={decideRequest} className="grid gap-2.5 rounded-xl border border-brand-100 bg-brand-50/50 p-3 sm:justify-items-start">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="approve" />
                    <Signature reasonHint={r.kind === "super_admin" ? "e.g. joining as a director" : r.kind === "landlord" ? "e.g. called them, ID matches" : "e.g. checked the receipt book"} />
                    <Submit className="btn-primary w-full sm:w-auto">{needsTwoDirectors(r.kind) ? "Approve (2 of 2)" : "Approve & do it"}</Submit>
                  </form>
                  <details className="rounded-xl border border-stone-200 p-3">
                  <summary className="cursor-pointer font-semibold text-maroon-600">Turn it down</summary>
                  <form action={decideRequest} className="mt-2.5 grid justify-items-start gap-2.5">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="reject" />
                    <Signature reasonHint="Why not?" />
                    <Submit className="btn-outline btn-sm">Turn down</Submit>
                  </form>
                  </details>
                </div>
              </Row>
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionTitle title="Your requests" />
        <div className="card divide-y divide-stone-100 p-0">
          {mine.length === 0 && <div className="muted p-4">You haven&apos;t asked for anything. Ask from a new landlord&apos;s or staff member&apos;s page (approve), a tenant&apos;s charges (waive), a finished lease or a cancelled short stay (refund) or a receipt (reverse).</div>}
          {mine.map((r) => (
            <Row key={r.id} r={r}>
              {r.status === "pending" && (
                <form action={cancelRequest} className="mt-1.5"><input type="hidden" name="id" value={r.id} />
                  <ConfirmSubmit message="Withdraw this request?" className="text-xs font-semibold text-maroon-600 hover:underline">Withdraw</ConfirmSubmit></form>
              )}
            </Row>
          ))}
        </div>
      </section>

      {me.superAdmin && decided.length > 0 && (
        <section>
          <SectionTitle title="Recently decided" />
          <div className="card divide-y divide-stone-100 p-0">{decided.map((r) => <Row key={r.id} r={r} />)}</div>
        </section>
      )}
    </div>
  );
}
