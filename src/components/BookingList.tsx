import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { cancelStay } from "@/app/stay-actions";
import { db } from "@/db";
import { fmtDate, kampalaToday, ugx, ymd } from "@/lib/format";
import { canReview } from "@/lib/stays";
import { ConfirmSubmit } from "./client";
import { Badge, Empty } from "./ui";

/** Bookings, newest stay first. `office` adds guests' names and lets blocked dates be opened again. */
export async function BookingList({ where, empty, office }: { where: Prisma.BookingWhereInput; empty: string; office?: boolean }) {
  const rows = await db.booking.findMany({ where: { AND: [where, { status: { not: "expired" } }, { NOT: { status: "cancelled", total: 0 } }] }, include: { guest: { select: { name: true } }, unit: { include: { property: { select: { name: true } } } } }, orderBy: { checkIn: "desc" }, take: 100 });
  if (!rows.length) return <Empty title={empty} />;
  const today = kampalaToday();
  return (
    <div className="card divide-y divide-stone-100 p-0">
      {rows.map((b) => {
        const blocked = b.status === "blocked";
        const refund = b.refundDue ? `${ugx(b.refundDue)} ${b.refundPaidAt ? "refunded" : "to refund"}` : null;
        const body = (
          <>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-stone-800">{b.unit.property.name} · {b.unit.label}</div>
              <div className="text-xs text-stone-500">{fmtDate(b.checkIn)} → {fmtDate(b.checkOut)} · {b.nights} night{b.nights > 1 ? "s" : ""}{office && !blocked ? ` · ${b.guest.name}` : ""}{b.note ? ` · ${b.note}` : ""}</div>
              {refund && <div className="text-xs font-medium text-gold-700">{refund}</div>}
              {!office && canReview(b, today) && <div className="text-xs font-semibold text-brand-700">Rate your stay</div>}
            </div>
            <div className="shrink-0 text-right">{blocked ? null : <div className="text-sm font-semibold">{ugx(b.total)}</div>}<Badge>{blocked ? "closed" : b.status}</Badge></div>
          </>
        );
        return blocked
          ? <div key={b.id} className="flex items-center gap-3 px-4 py-3">{body}{office && ymd(b.checkOut) > today && <form action={cancelStay}><input type="hidden" name="id" value={b.id} /><ConfirmSubmit message="Open these dates for booking again?" className="btn-outline btn-sm">Open</ConfirmSubmit></form>}</div>
          : <Link key={b.id} href={`/stays/bookings/${b.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">{body}</Link>;
      })}
    </div>
  );
}
