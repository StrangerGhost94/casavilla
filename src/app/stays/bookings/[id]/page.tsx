import { notFound } from "next/navigation";
import { KeyRound } from "lucide-react";
import { cancelStay, rateStay } from "@/app/stay-actions";
import { BackLink } from "@/components/Back";
import { ConfirmSubmit, Submit } from "@/components/client";
import { FileButton } from "@/components/FileButton";
import { More } from "@/components/More";
import { StarInput, StarRow } from "@/components/StarInput";
import { Badge, Photo } from "@/components/ui";
import { db } from "@/db";
import { homeFor, requireUser } from "@/lib/auth";
import { fmtDate, kampalaToday, ugx, ymd } from "@/lib/format";
import { addDays, ARRIVAL_DAYS, freeUntil, guestRefund, policyOf, priceLines } from "@/lib/stay-price";
import { arrivalFor, bookingData, canReview } from "@/lib/stays";

export const metadata = { title: "Booking" };

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const d = await bookingData(Number((await params).id) || 0, me);
  if (!d || d.b.status === "blocked") notFound();
  const { b } = d;
  const p = b.unit.property;
  const isGuest = me.id === b.guestId, office = me.role === "manager"; // owners can look, and don't see how to reach the guest
  const today = kampalaToday(), checkIn = ymd(b.checkIn);
  const booked = ["confirmed", "completed"].includes(b.status);
  const free = freeUntil(b.cancelPolicy, checkIn, today);
  const back = isGuest ? guestRefund({ ...b, checkIn }, today) : b.total;
  const arrival = isGuest ? await arrivalFor(b) : null;
  const arrivalLater = isGuest && b.status === "confirmed" && !arrival && today < addDays(checkIn, -ARRIVAL_DAYS) && (await db.stayArrival.count({ where: { unitId: b.unitId } })) > 0;
  const map = p.lat != null ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.location + ", Uganda")}`;
  const row = (k: string, v: string, cls = "") => <div className={`flex justify-between gap-3 ${cls}`}><span>{k}</span><span className="shrink-0">{v}</span></div>;
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-8">
      <BackLink href={homeFor(me.role)} className="btn-ghost">← Back</BackLink>
      <div className="card overflow-hidden p-0">
        <Photo id={p.photoId} alt={p.name} className="h-40 w-full" />
        <div className="space-y-3 p-5">
          <div className="flex items-start justify-between gap-2">
            <div><h1 className="text-lg font-bold text-brand-950">{p.name} · {b.unit.label}</h1><div className="text-xs text-stone-500">{p.location}</div></div>
            <Badge>{b.status}</Badge>
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-stone-50 p-3 text-sm">
            <div><div className="text-xs text-stone-500">Check-in</div><div className="font-semibold">{fmtDate(b.checkIn)}</div><div className="text-xs text-stone-500">from {b.unit.checkInFrom}</div></div>
            <div><div className="text-xs text-stone-500">Check-out</div><div className="font-semibold">{fmtDate(b.checkOut)}</div><div className="text-xs text-stone-500">by {b.unit.checkOutBy}</div></div>
          </div>
          {!isGuest && <div className="text-sm">Guest: <b>{office ? b.guest.name : b.guest.name.split(" ")[0]}</b>{office && <> · <a className="link" href={`tel:${b.guest.phone}`}>{b.guest.phone}</a></>}</div>}
          <div className="space-y-1 text-sm">
            {priceLines(b.nightPrices.length ? b.nightPrices : Array(b.nights).fill(b.nightly) as number[]).map((l) => <div key={l.price}>{row(`${ugx(l.price)} × ${l.n} night${l.n > 1 ? "s" : ""}`, ugx(l.price * l.n))}</div>)}
            {b.discount > 0 && row("Longer-stay discount", `−${ugx(b.discount)}`, "text-brand-700")}
            {b.cleaningFee > 0 && row("Cleaning", ugx(b.cleaningFee))}
            {row(`Total, ${b.guests} guest${b.guests > 1 ? "s" : ""}`, ugx(b.total), "border-t border-stone-100 pt-1 font-bold")}
            {b.receiptNo && <div className="text-xs text-stone-500">Receipt {b.receiptNo}</div>}
          </div>
          {b.status === "cancelled" && b.paidAt && (
            <div className="space-y-1 rounded-xl bg-gold-50 p-3 text-sm text-gold-800">
              {b.refundDue > 0 ? <b>{b.refundPaidAt ? `${ugx(b.refundDue)} refunded on ${fmtDate(b.refundPaidAt)}` : `${ugx(b.refundDue)} to be refunded`}</b> : <b>No refund is due</b>}
              {b.refundDue > 0 && !b.refundPaidAt && isGuest && <p className="text-xs">CasaVilla sends it to the Mobile Money number you paid with.</p>}
              {b.refundPaidAt && b.refundRef && <p className="text-xs">Transaction {b.refundRef}</p>}
              {b.total > b.refundDue && <p className="text-xs">{ugx(b.total - b.refundDue)} was kept under the cancellation rule.</p>}
            </div>
          )}
          {b.note && <div className="rounded-lg bg-gold-50 p-2 text-xs text-gold-800">{b.note}</div>}
          {booked && (
            <>
              {p.landmark && <div className="text-xs text-stone-600">Landmark: {p.landmark}</div>}
              <div className="grid grid-cols-2 gap-2">
                {isGuest || office ? <FileButton href={`/stays/bookings/${b.id}/pdf`} name={`Booking-${b.receiptNo ?? b.reference}.pdf`} className="btn-primary btn-sm w-full">Receipt PDF</FileButton> : null}
                <a href={map} target="_blank" rel="noreferrer" className="btn-outline btn-sm">Directions</a>
              </div>
            </>
          )}
        </div>
      </div>

      {arrival && (
        <div className="card">
          <div className="flex items-center gap-2 font-semibold text-brand-950"><KeyRound className="h-5 w-5 text-brand-700" /> Getting in</div>
          <p className="mt-2 whitespace-pre-line break-words text-sm text-stone-700">{arrival}</p>
        </div>
      )}
      {arrivalLater && <p className="rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-600">How to get in and the Wi-Fi details appear here on {fmtDate(new Date(`${addDays(checkIn, -ARRIVAL_DAYS)}T00:00:00Z`))}.</p>}

      {isGuest && canReview(b, today) && (
        <form id="review" action={rateStay} className="card scroll-mt-20 space-y-3">
          <input type="hidden" name="id" value={b.id} />
          <div className="h2">How was your stay?</div>
          <StarInput />
          <textarea name="review" rows={3} maxLength={500} className="input" placeholder="What should other guests know? (optional)" aria-label="Your review" />
          <p className="text-xs text-stone-500">Your stars, words and first name show on this home&apos;s page.</p>
          <Submit className="btn-primary w-full">Send review</Submit>
        </form>
      )}
      {b.rating && <div className="card space-y-1.5"><div className="flex items-center gap-2 text-sm font-semibold text-brand-950">{isGuest ? "Your review" : "Guest's review"} <StarRow n={b.rating} /></div>{b.review && <p className="break-words text-sm text-stone-700">{b.review}</p>}{isGuest && b.reviewHidden && <p className="text-xs text-stone-500">CasaVilla hid the words from the public page. Your stars still count.</p>}</div>}

      {(isGuest || office) && ["pending", "confirmed"].includes(b.status) && checkIn > today && (
        <More title="Cancel booking" hint={b.status === "pending" ? "Nothing has been paid yet" : !isGuest ? "The guest gets everything back" : free ? `Full refund until ${fmtDate(new Date(`${free}T00:00:00Z`))}` : policyOf(b.cancelPolicy).text}>
          {b.status === "confirmed" && (
            <div className="space-y-1 text-sm">{row(isGuest ? "You get back" : "Guest gets back", ugx(back), "font-bold text-brand-800")}{b.total > back && row("Kept", ugx(b.total - back), "text-stone-600")}</div>
          )}
          <form action={cancelStay}>
            <input type="hidden" name="id" value={b.id} />
            <ConfirmSubmit message={b.status === "pending" ? "Cancel this booking?" : isGuest ? `Cancel this booking? You get ${ugx(back)} back.` : `Cancel this guest's booking? ${ugx(back)} will be refunded.`} className="btn-outline btn-sm w-full text-maroon-600">Cancel booking</ConfirmSubmit>
          </form>
        </More>
      )}
    </main>
  );
}
