import { DoorOpen } from "lucide-react";
import type { Lease } from "@prisma/client";
import { cancelNotice, confirmNotice, giveNotice, withdrawNotice } from "@/app/leaving-actions";
import { daysBetween, fmtDate, kampalaToday, ymd } from "@/lib/format";
import { lastLeavingDay } from "@/lib/leaving";
import { ConfirmSubmit, Submit } from "./client";
import { More } from "./More";
import { Field } from "./ui";

const Day = ({ value, label = "Day of moving out" }: { value?: Date | null; label?: string }) => (
  <Field label={label}><input name="leavingOn" type="date" className="input" min={kampalaToday()} max={lastLeavingDay()} defaultValue={value ? ymd(value) : undefined} required /></Field>
);
const inDays = (on: Date) => { const n = daysBetween(kampalaToday(), ymd(on)); return n > 1 ? `in ${n} days` : n === 1 ? "tomorrow" : n === 0 ? "today" : `${-n} day${n === -1 ? "" : "s"} ago`; };

function Head({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-50 text-gold-700"><DoorOpen className="h-5 w-5" /></span>
      <div className="min-w-0"><div className="font-semibold text-brand-950">{title}</div><p className="mt-0.5 text-xs text-stone-500">{children}</p></div>
    </div>
  );
}

/** On the tenant's lease page: say they're moving out, see whether the office has confirmed the day. */
export function TenantLeaving({ l }: { l: Lease }) {
  if (l.status !== "active") return null;
  if (!l.leavingOn) {
    const past = ymd(l.endDate) < kampalaToday();
    return (
      <More title="Moving out?" hint="Tell the office the day you're leaving">
        <form action={giveNotice} className="space-y-3">
          <Day />
          <p className="text-xs text-stone-500">
            {past ? "Your lease has passed its end date, so it runs month to month and your agreement asks for at least 30 days' notice." : `Your lease runs until ${fmtDate(l.endDate)}. If you leave earlier, the office will talk to you about what your agreement says.`}
          </p>
          <ConfirmSubmit message="Tell CasaVilla you are moving out on this day?" className="btn-outline btn-sm">Send my notice</ConfirmSubmit>
        </form>
      </More>
    );
  }
  if (l.leavingOkAt) return (
    <div className="card">
      <Head title={`Moving out ${fmtDate(l.leavingOn)}`}>Confirmed by the office. They will check the home with you, then settle your deposit and anything owed. If your plans change, contact the office.</Head>
    </div>
  );
  return (
    <div className="card space-y-3">
      <Head title={`You're moving out ${fmtDate(l.leavingOn)}`}>The office has your notice and will confirm the day.</Head>
      <More title="Change the day, or stay">
        <form action={giveNotice} className="space-y-3"><Day value={l.leavingOn} label="New day" /><Submit className="btn-outline btn-sm">Change the day</Submit></form>
        <form action={withdrawNotice} className="border-t border-stone-100 pt-3"><ConfirmSubmit message="Take back your notice and stay?" className="btn-outline btn-sm">I&apos;m staying</ConfirmSubmit></form>
      </More>
    </div>
  );
}

/** On the office's tenant page: confirm the tenant's day, record one they told you, or take it back. */
export function OfficeLeaving({ l, name, canShow }: { l: Lease; name: string; canShow: boolean }) {
  const form = (button: string) => (
    <form action={confirmNotice} className="space-y-3 text-sm">
      <input type="hidden" name="id" value={l.id} />
      <Day value={l.leavingOn} />
      {canShow && <label className="flex items-start gap-2"><input type="checkbox" name="shown" defaultChecked={l.leavingOkAt ? l.leavingShown : true} className="mt-0.5 accent-brand-700" /> <span>Show the home as &ldquo;Free from&rdquo; that day <span className="block text-xs text-stone-500">People can ask to be told about homes like it. They can apply once it is empty.</span></span></label>}
      <Submit className="btn-primary btn-sm">{button}</Submit>
    </form>
  );
  const stays = <form action={cancelNotice}><input type="hidden" name="id" value={l.id} /><ConfirmSubmit message={`Cancel this notice? ${name} will be told the lease carries on.`} className="btn-outline btn-sm">They are staying</ConfirmSubmit></form>;
  if (!l.leavingOn) return <More title="Record a moving-out notice" hint="When the tenant tells you by phone or in person">{form("Save and tell the tenant")}</More>;
  if (!l.leavingOkAt) return (
    <div className="card space-y-3 border-gold-200">
      <Head title={`Moving out ${fmtDate(l.leavingOn)}?`}>{name} asked for this day ({inDays(l.leavingOn)}). Agree it with them, then confirm.</Head>
      {form("Confirm the day")}
      {stays}
    </div>
  );
  const late = ymd(l.leavingOn) < kampalaToday();
  return (
    <div className={`card space-y-3 ${late ? "border-maroon-100" : ""}`}>
      <Head title={`Moving out ${fmtDate(l.leavingOn)}`}>
        {late ? "That day has passed. End the lease under \"Move-out & settle\", or change the day." : `Confirmed, ${inDays(l.leavingOn)}.${canShow ? l.leavingShown ? " Shown on the marketplace as free from that day." : " Not shown on the marketplace yet." : ""}`}
      </Head>
      <More title="Change something" hint={canShow ? "The day, or whether it is shown" : "The day"}>{form("Save")}<div className="border-t border-stone-100 pt-3">{stays}</div></More>
    </div>
  );
}
