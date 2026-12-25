import Link from "next/link";
import { db } from "@/db";
import { requestStayRefund } from "@/app/approval-actions";
import { addSpecialPrice, blockStayDates, hideReview, removeSpecialPrice, saveArrival } from "@/app/stay-actions";
import { fmtDate, kampalaStart, kampalaToday, ugx } from "@/lib/format";
import { addDays, policyOf } from "@/lib/stay-price";
import { bookedNightsOf, keptOf, PAID_STAYS, REFUND_OWED, specialsOf } from "@/lib/stays";
import { layoutKey } from "@/lib/unit-kind";
import { BookingList } from "./BookingList";
import { ConfirmSubmit, Submit } from "./client";
import { Money } from "./Money";
import { More } from "./More";
import { Signature } from "./Signature";
import { StarRow } from "./StarInput";
import { StayCalendar } from "./StayCalendar";
import { Badge, Empty, PageHeader, SectionTitle, Stat } from "./ui";

/** The office's view: refunds to pay, earnings, each place's calendar, prices and arrival details, reviews, bookings. */
export async function HostStays() {
  const today = kampalaToday();
  const units = await db.unit.findMany({ where: { mode: "short" }, include: { property: { select: { name: true } }, arrival: true }, orderBy: { id: "asc" } });
  const ids = units.map((u) => u.id), here = { unitId: { in: ids } };
  const [paid, upcoming, nights, specials, refunds, asked, reviews] = await Promise.all([
    db.booking.findMany({ where: { ...here, ...PAID_STAYS, paidAt: { gte: kampalaStart(`${today.slice(0, 7)}-01`) } }, select: { total: true, refundDue: true } }),
    db.booking.count({ where: { ...here, status: "confirmed", checkIn: { gte: new Date(`${today}T00:00:00Z`) } } }),
    bookedNightsOf(ids, today, addDays(today, 95)),
    specialsOf(ids),
    db.booking.findMany({ where: REFUND_OWED, include: { guest: { select: { name: true } }, unit: { select: { label: true, property: { select: { name: true } } } } }, orderBy: { cancelledAt: "asc" } }),
    db.approvalRequest.findMany({ where: { entity: "booking", kind: "refund", status: "pending" }, select: { entityId: true } }),
    db.booking.findMany({ where: { rating: { not: null } }, include: { guest: { select: { name: true } }, unit: { select: { label: true, property: { select: { name: true } } } } }, orderBy: { reviewedAt: "desc" }, take: 30 }),
  ]);
  const waiting = new Set(asked.map((a) => a.entityId));
  const next30 = units.reduce((s, u) => s + [...nights.get(u.id)!].filter((d) => d < addDays(today, 30)).length, 0);
  const occ = units.length ? Math.round((next30 / (units.length * 30)) * 100) : 0;
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Short stays" subtitle="Nightly bookings, paid by Mobile Money. The usual price, weekend price, discounts and cancellation rule are in the unit's details on the property page." />

      {refunds.length > 0 && (
        <section id="refunds" className="mb-6 scroll-mt-20">
          <SectionTitle title={`Refunds to pay · ${refunds.length}`} />
          <div className="card divide-y divide-stone-100 p-0">
            {refunds.map((b) => (
              <div key={b.id} className="space-y-2.5 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><Link href={`/stays/bookings/${b.id}`} className="font-semibold text-stone-800 hover:underline">{b.guest.name}</Link>
                    <div className="text-xs text-stone-500">{b.unit.property.name} · {b.unit.label}, {fmtDate(b.checkIn)} → {fmtDate(b.checkOut)}</div>
                    <div className="text-xs text-stone-600">Send to {b.phone ?? "the number they paid with"}{b.method ? ` (${b.method === "airtel" ? "Airtel" : "MTN"})` : ""}{b.note ? ` · ${b.note}` : ""}</div></div>
                  <div className="shrink-0 text-right font-bold text-maroon-600">{ugx(b.refundDue)}</div>
                </div>
                {waiting.has(b.id) ? <Badge color="gold">Waiting for a super admin to approve</Badge> : (
                  <More title="I've sent it" hint="A super admin then approves, and the guest is told">
                    <form action={requestStayRefund} className="space-y-2.5">
                      <input type="hidden" name="id" value={b.id} />
                      <label className="block"><span className="label">Transaction ID from the Mobile Money message</span><input name="ref" required minLength={3} maxLength={60} className="input py-2" autoComplete="off" /></label>
                      <Signature reasonHint="e.g. guest cancelled, sent from the office line" />
                      <Submit className="btn-primary btn-sm">Refund paid: send for approval</Submit>
                    </form>
                  </More>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {units.length === 0 ? <Empty title="No short-stay units yet">Open a property, edit a unit&apos;s details and choose “Short stays (Airbnb-style)”.</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 max-sm:[&>:first-child]:col-span-2 sm:grid-cols-3">
            <Stat label="Earned this month" value={ugx(paid.reduce((s, b) => s + keptOf(b), 0))} />
            <Stat label="Upcoming stays" value={upcoming} />
            <Stat label="Booked next 30 days" value={`${occ}%`} />
          </div>
          {units.map((u) => {
            const special = specials.get(u.id)!, alike = units.filter((x) => layoutKey(x) === layoutKey(u)).length;
            return (
              <div key={u.id} className="card mt-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><Link href={`/manager/properties/${u.propertyId}`} className="font-semibold text-brand-950 hover:underline">{u.property.name} · {u.label}</Link>
                    <div className="text-xs text-stone-500">{policyOf(u.cancelPolicy).name} cancellation{u.weeklyPct ? ` · ${u.weeklyPct}% off a week` : ""}{u.monthlyPct ? ` · ${u.monthlyPct}% off a month` : ""}</div></div>
                  <div className="shrink-0 text-right text-sm text-stone-600">{ugx(u.nightlyRate ?? 0)}/night{u.weekendRate ? <div className="text-xs">{ugx(u.weekendRate)} Fri & Sat</div> : null}</div>
                </div>
                <StayCalendar booked={nights.get(u.id)!} today={today} />
                <More title="Special prices" hint={special.length ? special.map((s) => `${s.label ?? fmtDate(s.from)}: ${ugx(s.price)}`).join(", ") : "Christmas, a big event, a quiet month"}>
                  {special.map((s) => (
                    <form key={s.id} action={removeSpecialPrice} className="flex items-center justify-between gap-3 text-sm">
                      <input type="hidden" name="id" value={s.id} />
                      <span className="min-w-0">{s.label && <b>{s.label} · </b>}{fmtDate(s.from)}{s.to !== s.from && ` to ${fmtDate(s.to)}`}<span className="block text-xs text-stone-500">{ugx(s.price)} a night</span></span>
                      <ConfirmSubmit message="Remove this special price? Bookings already made keep it." className="btn-outline btn-sm shrink-0">Remove</ConfirmSubmit>
                    </form>
                  ))}
                  <form action={addSpecialPrice} className="grid grid-cols-2 gap-2">
                    <input type="hidden" name="unitId" value={u.id} />
                    <label><span className="label">First night</span><input type="date" name="from" min={today} className="input py-2" required /></label>
                    <label><span className="label">Last night</span><input type="date" name="to" min={today} className="input py-2" required /></label>
                    <label><span className="label">Price a night</span><Money name="price" min={5000} className="input py-2" required /></label>
                    <label><span className="label">Name (optional)</span><input name="label" maxLength={40} className="input py-2" placeholder="Christmas" /></label>
                    {alike > 1 && <label className="col-span-full flex items-center gap-2 text-sm"><input type="checkbox" name="all" defaultChecked className="accent-brand-700" /> For all {alike} places like this in the building</label>}
                    <div className="col-span-full"><Submit className="btn-outline btn-sm">Add price</Submit></div>
                  </form>
                </More>
                <More title="Arrival details" hint={u.arrival ? "Saved. Guests see them from 2 days before check-in" : "Gate, keys, Wi-Fi: not added yet"}>
                  <form action={saveArrival} className="space-y-2">
                    <input type="hidden" name="unitId" value={u.id} />
                    <textarea name="arrivalInfo" rows={4} maxLength={1500} defaultValue={u.arrival?.arrivalInfo ?? ""} className="input" aria-label="Arrival details" placeholder={"Who meets the guest and where\nHow to get in\nWi-Fi name and password"} />
                    <p className="text-xs text-stone-500">Only a guest who has paid sees this. The exact location and directions show as soon as they book.</p>
                    <Submit className="btn-outline btn-sm">Save</Submit>
                  </form>
                </More>
                <More title="Block dates" hint="Repairs, or the owner is using it">
                  <form action={blockStayDates} className="grid grid-cols-2 gap-2">
                    <input type="hidden" name="unitId" value={u.id} />
                    <label><span className="label">Close from</span><input type="date" name="from" min={today} className="input py-2" required /></label>
                    <label><span className="label">Open again on</span><input type="date" name="to" min={today} className="input py-2" required /></label>
                    <input name="note" className="input col-span-full py-2" placeholder="Reason (e.g. repairs)" aria-label="Reason" />
                    <div className="col-span-full"><Submit className="btn-outline btn-sm">Block dates</Submit></div>
                  </form>
                </More>
              </div>
            );
          })}
          <SectionTitle title="Bookings" />
          <BookingList where={here} empty="No bookings yet" office />
        </>
      )}

      {reviews.length > 0 && (
        <section id="reviews" className="scroll-mt-20">
          <SectionTitle title="Reviews" />
          <div className="card divide-y divide-stone-100 p-0">
            {reviews.map((b) => (
              <div key={b.id} className="space-y-1 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3"><StarRow n={b.rating!} /><span className="text-xs text-stone-500">{b.guest.name} · {b.unit.property.name} · {b.unit.label} · {fmtDate(b.reviewedAt)}</span></div>
                {b.review && <p className={`break-words ${b.reviewHidden ? "text-stone-400 line-through" : "text-stone-700"}`}>{b.review}</p>}
                {b.review && <form action={hideReview}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="hide" value={b.reviewHidden ? "0" : "1"} />
                  <ConfirmSubmit message={b.reviewHidden ? "Show these words to the public again?" : "Hide these words? Only do this for insults or private details. The stars still count."} className="text-xs font-semibold text-brand-700 hover:underline">{b.reviewHidden ? "Show the words again" : "Hide the words"}</ConfirmSubmit></form>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
