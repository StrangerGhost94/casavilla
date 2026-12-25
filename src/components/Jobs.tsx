import { BackLink } from "@/components/Back";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db, type User } from "@/db";
import { fmtDate, fmtDateTime, ugx } from "@/lib/format";
import { Check, ChevronRight, Repeat as RepeatIcon, Sparkles, Star } from "lucide-react";
import { CategoryIcon } from "@/lib/icons";
import { Badge, Empty, Photo } from "./ui";
import { ConfirmSubmit, Submit } from "./client";
import { PhotoZoom } from "./PhotoViewer";
import { addNote, assignProvider, providerRespond, stopRepeat, tickTask, cancelJob, reopenJob, decideQuote, rateJob } from "@/app/job-actions";
import { JOB_LABEL, payerOf } from "@/lib/rules";
import { providerStats, rankProviders } from "@/lib/insights";
import { coverage, crumbText, trailFor } from "@/lib/geo";
import { fileUrl } from "@/lib/file-url";
import { tasksOf, track } from "@/lib/job-track";
import { REPEAT, SLOT, type PriceDetail, type Repeat, type Slot } from "@/lib/service-pricing";
import { JobTrack, TrackBar } from "./JobTrack";
import { LiveJob } from "./LiveJob";

const jobInclude = {
  requester: { select: { name: true, phone: true } },
  provider: { select: { name: true, businessName: true, phone: true } },
  property: { select: { name: true, location: true, landmark: true, lat: true, lng: true } },
  unit: { select: { label: true } },
  service: { select: { title: true } },
} satisfies Prisma.JobInclude;

/** `urgentFirst` puts urgent jobs at the top ("urgent" > "normal" > "low" also sorts that way as text). `empty={null}` shows nothing when there are none. */
export async function JobList({ where, base, empty = "No jobs yet", urgentFirst = false }: { where: Prisma.JobWhereInput; base: string; empty?: string | null; urgentFirst?: boolean }) {
  const rows = await db.job.findMany({ where, include: jobInclude, orderBy: urgentFirst ? [{ priority: "desc" }, { updatedAt: "desc" }] : { updatedAt: "desc" } });
  if (!rows.length) return empty === null ? null : <Empty title={empty} />;
  return (
    <div className="card divide-y divide-stone-100 p-0">
      {rows.map((j) => (
        <Link key={j.id} href={`${base}/${j.id}`} className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-stone-50">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${j.priority === "urgent" ? "bg-maroon-50 text-maroon-600" : "bg-brand-50 text-brand-700"}`}>
            <CategoryIcon category={j.category} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 text-sm font-semibold text-stone-800">{j.title}</div>
            <div className="text-xs text-stone-500">
              {j.property ? `${j.property.name}${j.unit ? ` · ${j.unit.label}` : ""}` : j.category}
              {" · "}{j.provider ? j.provider.businessName || j.provider.name : "No provider yet"}
            </div>
            <div className="mt-0.5 text-[12px] text-stone-400">
              {j.requester.name} · {j.scheduledFor && !["done", "cancelled"].includes(j.status) ? `Visit ${fmtDate(j.scheduledFor)}` : fmtDate(j.updatedAt)}{j.priority === "urgent" && <span className="font-semibold text-maroon-600"> · Urgent</span>}
            </div>
            {!["done", "cancelled"].includes(j.status) && <TrackBar percent={track(j)?.percent ?? 0} className="mt-2 h-1.5" />}
          </div>
          <Badge>{j.status === "in_progress" ? "in progress" : j.status}</Badge>
          <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
        </Link>
      ))}
    </div>
  );
}

export async function JobDetail({ id, viewer, back }: { id: number; viewer: User; back: string }) {
  const j = await db.job.findUnique({ where: { id }, include: jobInclude });
  if (!j) notFound();
  const party = viewer.role === "manager" || [j.requesterId, j.landlordId, j.providerId].includes(viewer.id);
  if (!party) notFound();
  const r = {
    property: j.property?.name, location: j.property?.location, unit: j.unit?.label, service: j.service?.title,
    requester: j.requester.name, requesterPhone: j.requester.phone,
    provider: j.provider?.businessName, providerName: j.provider?.name, providerPhone: j.provider?.phone,
  };

  const trail = await trailFor(j.locationId);
  const cover = viewer.role === "provider" && j.providerId === viewer.id && trail.length ? await coverage(viewer.id, `/${trail.map((c) => c.id).join("/")}/`) : undefined;
  const notes = (await db.jobNote.findMany({ where: { jobId: j.id }, include: { author: { select: { name: true, businessName: true, role: true } } }, orderBy: { createdAt: "asc" } }))
    .map((n) => ({ n, author: n.author.name, business: n.author.businessName, role: n.author.role }));
  const canAssign = (viewer.role === "manager" || (viewer.role === "landlord" && j.landlordId === viewer.id)) && !["done", "cancelled"].includes(j.status);
  const ranked = canAssign ? (await rankProviders(j)).filter((p) => p.id !== j.providerId) : [];
  const top = ranked.filter((p) => p.category).slice(0, 3);
  const payer = payerOf(j);
  const canDecideQuote = j.status === "quoted" && (viewer.role === "manager" || viewer.id === payer || viewer.id === j.landlordId);
  const canRate = j.status === "done" && !!j.providerId && !j.rating && (viewer.id === j.requesterId || viewer.id === j.landlordId);
  const pstats = j.providerId ? (await providerStats([j.providerId])).get(j.providerId) : undefined;
  const canCancel = (viewer.role === "manager" || j.requesterId === viewer.id || j.landlordId === viewer.id);
  const who = r.provider || r.providerName || "the provider";
  const tr = track(j, r.provider || r.providerName || undefined), tasks = tasksOf(j);
  const detail = j.priceDetail as PriceDetail | null;
  const visit = j.scheduledFor ? `${fmtDate(j.scheduledFor)}${j.slot ? `, ${SLOT[j.slot as Slot].toLowerCase()}` : ""}` : null;
  const mine = viewer.role === "provider" && j.providerId === viewer.id;
  const act = (action: string) => <><input type="hidden" name="jobId" value={j.id} /><input type="hidden" name="action" value={action} /></>;
  const hidden = <input type="hidden" name="jobId" value={j.id} />;

  return (
    <div>
      <BackLink href={back} className="link hidden text-sm lg:inline">← Back</BackLink>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="h1">{j.title}</h1>
          <div className="muted mt-1">{j.category} · opened {fmtDate(j.createdAt)} by {r.requester}</div>
          {!tr && <div className="mt-1 text-sm font-medium text-brand-800">{JOB_LABEL[j.status]}</div>}
        </div>
        <div className="flex gap-2"><Badge>{j.priority}</Badge><Badge>{j.status === "in_progress" ? "in progress" : j.status}</Badge></div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {!["done", "cancelled"].includes(j.status) && <LiveJob id={j.id} at={j.updatedAt.getTime()} />}
          {tr && <JobTrack t={tr} visit={visit} />}
          {canDecideQuote && (
            <div className="card space-y-3 border-gold-200 bg-gold-50/40">
              <div className="h2">Approve the quote?</div>
              <p className="text-sm text-stone-600">{r.provider || r.providerName} {j.acceptedAt && detail ? "asks for a new total of" : "will do this for"} <span className="font-semibold text-stone-900">{ugx(j.quote)}</span>{j.acceptedAt && detail ? `, instead of ${ugx(detail.agreed)}. The reason is in the updates.` : ". Work starts once you approve."}</p>
              <div className="grid grid-cols-2 gap-2">
                <form action={decideQuote}>{hidden}<input type="hidden" name="decision" value="approve" /><Submit className="btn-primary w-full">Approve</Submit></form>
                <form action={decideQuote}>{hidden}<input type="hidden" name="decision" value="reject" /><Submit className="btn-outline w-full">{j.acceptedAt && detail ? "No, keep the old price" : "Ask for a new quote"}</Submit></form>
              </div>
            </div>
          )}
          {canRate && (
            <form action={rateJob} className="card space-y-3">
              {hidden}
              <div className="h2">How did {who} do?</div>
              <div className="flex flex-row-reverse justify-end gap-1 [&>label:has(:checked)~label_svg]:fill-gold-400 [&>label:has(:checked)~label_svg]:text-gold-400">
                {[5, 4, 3, 2, 1].map((n) => (
                  <label key={n} className="cursor-pointer">
                    <input type="radio" name="rating" value={n} required className="peer sr-only" aria-label={`${n} star${n > 1 ? "s" : ""}`} />
                    <Star className="h-8 w-8 text-stone-300 transition peer-checked:fill-gold-400 peer-checked:text-gold-400" />
                  </label>
                ))}
              </div>
              <p className="-mt-1 text-[12px] text-stone-400">Tap a star (5 = excellent)</p>
              <input name="review" className="input" placeholder="A few words (optional)" maxLength={500} />
              <Submit className="btn-primary w-full">Submit rating</Submit>
            </form>
          )}
          {mine && !["done", "cancelled"].includes(j.status) && (
            <div className="card space-y-3">
              <div className="h2">{j.status === "assigned" ? "Can you do this job?" : "What next?"}</div>
              {j.status === "assigned" && (
                <>
                  {detail && <form action={providerRespond}>{act("accept")}<Submit className="btn-primary w-full">Accept for {ugx(detail.agreed)}</Submit></form>}
                  <form action={providerRespond} className="space-y-2">
                    {hidden}<input type="hidden" name="action" value="accept" />
                    <input name="quote" type="number" min={0} required={!!detail} className="input" placeholder={detail ? "Or ask for a different price (UGX)" : "Your quote in UGX (optional)"} inputMode="numeric" />
                    <p className="text-[12px] text-stone-500">With a quote, the {j.serviceId ? "customer" : "CasaVilla office"} approves it before you start.</p>
                    <Submit className={detail ? "btn-outline w-full" : "btn-primary w-full"}>{detail ? "Send this price" : "Accept / send quote"}</Submit>
                  </form>
                  <form action={providerRespond} className="space-y-2">{hidden}<input type="hidden" name="action" value="decline" /><input name="reason" className="input" placeholder="Reason for declining (optional)" /><Submit className="btn-outline w-full">Decline</Submit></form>
                </>
              )}
              {j.status === "accepted" && !j.onWayAt && !j.arrivedAt && (
                <form action={providerRespond} className="space-y-2">{act("onway")}
                  <label className="block"><span className="label">How long will it take to get there?</span><select name="eta" defaultValue="30" className="input">{[10, 20, 30, 45, 60, 90, 120].map((n) => <option key={n} value={n}>About {n < 60 ? `${n} minutes` : n === 60 ? "1 hour" : n === 90 ? "1½ hours" : "2 hours"}</option>)}</select></label>
                  <Submit className="btn-primary w-full" doneText="Sent">I&apos;m on my way</Submit>
                </form>
              )}
              {j.status === "accepted" && !j.arrivedAt && <form action={providerRespond}>{act("arrived")}<Submit className={j.onWayAt ? "btn-primary w-full" : "btn-outline w-full"} doneText="Sent">I&apos;ve arrived</Submit></form>}
              {j.status === "accepted" && <form action={providerRespond}>{act("start")}<Submit className={j.arrivedAt ? "btn-primary w-full" : "btn-ghost w-full"}>Start work</Submit></form>}
              {detail && ["accepted", "in_progress"].includes(j.status) && (
                <details open={detail.needsQuote && !!j.arrivedAt}><summary className="cursor-pointer text-sm font-semibold text-brand-800">{detail.needsQuote ? "Send the price for the work" : "More work than booked? Send a new price"}</summary>
                  <form action={providerRespond} className="mt-2 space-y-2">{act("requote")}
                    <input name="quote" type="number" min={1000} required inputMode="numeric" className="input" placeholder="New full price (UGX)" aria-label="New full price" />
                    <input name="why" required maxLength={300} className="input" placeholder="What is it for?" aria-label="What is it for?" />
                    <p className="text-[12px] text-stone-500">This is the whole price, with the {ugx(detail.agreed)} already agreed inside it. The customer approves it first.</p>
                    <Submit className="btn-outline w-full" doneText="Sent">Send for approval</Submit>
                  </form>
                </details>
              )}
              {j.status === "accepted" && <details><summary className="cursor-pointer text-xs text-stone-500">Can&apos;t do it any more?</summary><form action={providerRespond} className="mt-2 space-y-2">{act("decline")}<input name="reason" required className="input" placeholder="Reason" aria-label="Reason" /><ConfirmSubmit message="Give this job up?" className="btn-outline w-full">Give the job up</ConfirmSubmit></form></details>}
              {j.status === "quoted" && <div className="muted">Your quote of {ugx(j.quote)} is waiting for approval.</div>}
              {j.status === "in_progress" && (
                <form action={providerRespond} className="space-y-2">{hidden}<input type="hidden" name="action" value="done" />
                  <label className="block"><span className="label">Final cost (UGX)</span><input name="cost" type="number" min={0} className="input" defaultValue={j.quote ?? undefined} placeholder="Optional" inputMode="numeric" /></label>
                  <Submit className="btn-primary w-full">Mark as done</Submit>
                </form>
              )}
            </div>
          )}
          {tasks.length > 0 && ["accepted", "quoted", "in_progress", "done"].includes(j.status) && (
            <div className="card">
              <div className="flex items-baseline justify-between"><div className="h2">What&apos;s being done</div><span className="text-xs text-stone-500">{tasks.filter((x) => x.done).length} of {tasks.length}</span></div>
              <ul className="mt-3 space-y-1">
                {tasks.map((x, i) => {
                  const row = <><span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${x.done ? "border-brand-700 bg-brand-700 text-white" : "border-stone-300"}`}>{x.done && <Check className="h-3.5 w-3.5" />}</span><span className={`text-left text-sm ${x.done ? "text-stone-500" : "text-stone-800"}`}>{x.label}</span></>;
                  return (
                    <li key={i}>
                      {mine && j.status === "in_progress"
                        ? <form action={tickTask}>{hidden}<input type="hidden" name="i" value={i} /><input type="hidden" name="on" value={x.done ? "0" : "1"} /><button aria-pressed={x.done} className="flex w-full items-center gap-3 rounded-xl px-1 py-2 hover:bg-stone-50">{row}</button></form>
                        : <div className="flex items-center gap-3 px-1 py-2">{row}</div>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="card">
            <div className="h2">Details</div>
            <p className="mt-2 whitespace-pre-line text-stone-700">{j.description}</p>
            {j.photoId && <PhotoZoom src={fileUrl(j.photoId, 1600)} alt="Repair photo" className="block"><Photo id={j.photoId} alt="Job photo" className="mt-4 max-h-80 rounded-lg" /></PhotoZoom>}
          </div>

          <div className="card">
            <div className="h2">Updates</div>
            <div className="mt-3 space-y-3">
              {notes.length === 0 && <div className="muted">No updates yet.</div>}
              {notes.map((n) => n.n.system ? (
                <div key={n.n.id} className="flex items-start gap-2 px-1 text-xs text-stone-500">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-400" />
                  <span><span className="text-stone-700">{n.n.body}</span> · {fmtDateTime(n.n.createdAt)}</span>
                </div>
              ) : (
                <div key={n.n.id} className={`rounded-lg p-3 text-sm ${n.n.authorId === viewer.id ? "bg-brand-50" : "bg-stone-50"}`}>
                  <div className="text-xs font-semibold text-stone-500">{n.business || n.author} · <span className="capitalize">{n.role}</span> · {fmtDateTime(n.n.createdAt)}</div>
                  <div className="mt-1 whitespace-pre-line">{n.n.body}</div>
                </div>
              ))}
            </div>
            <form action={addNote} className="mt-4 flex gap-2">
              {hidden}
              <input name="body" className="input" placeholder="Write an update…" required />
              <Submit className="btn-primary">Send</Submit>
            </form>
          </div>
        </div>

        <aside className="space-y-4">
          <div className="card space-y-3 text-sm">
            <div>
              <div className="label">Location</div>
              {r.property ? <>{r.property}{r.unit && ` · ${r.unit}`}<div className="text-stone-500">{r.location}</div></> : trail.length ? null : "Not linked to a property"}
              {trail.length > 0 && <div className="mt-1 text-xs text-brand-800">{crumbText(trail, true)}</div>}
              {j.property?.landmark && <div className="mt-1 text-xs text-stone-500">Landmark: {j.property.landmark}</div>}
              {j.property?.lat != null && j.property?.lng != null && (
                <a className="link mt-1 inline-block text-xs" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${j.property.lat}&mlon=${j.property.lng}#map=18/${j.property.lat}/${j.property.lng}`}>Open exact spot on map ↗</a>
              )}
              {cover === null && <div className="mt-1 rounded-lg bg-gold-50 px-2 py-1 text-[12px] text-gold-700">Outside your listed service areas</div>}
            </div>
            <div><div className="label">Requested by</div>{r.requester}<div className="text-stone-500">{r.requesterPhone}</div></div>
            <div><div className="label">Provider</div>{r.provider || r.providerName ? <>{r.provider || r.providerName}<div className="text-stone-500">{r.providerPhone}</div></> : <span className="text-stone-400">Not assigned yet</span>}</div>
            {r.service && <div><div className="label">Service booked</div>{r.service}</div>}
            {detail && <div><div className="label">What was booked</div><ul className="space-y-0.5 text-stone-600">{detail.lines.map((l) => <li key={l.label} className="flex justify-between gap-3"><span className="min-w-0">{l.label}</span><span className="shrink-0">{l.amount < 0 ? "−" : ""}{Math.abs(l.amount).toLocaleString("en-US")}</span></li>)}</ul></div>}
            {j.repeat && <div><div className="label">Regular visit</div><span className="flex items-center gap-1.5"><RepeatIcon className="h-3.5 w-3.5 text-brand-700" /> {REPEAT[j.repeat as Repeat].label}</span></div>}
            {j.quote != null && <div><div className="label">{j.status === "done" ? "Final cost" : j.status === "quoted" ? "Quote (awaiting approval)" : detail ? "Agreed price" : "Approved quote"}</div><span className="font-semibold">{ugx(j.quote)}</span></div>}
            {pstats?.rating && <div><div className="label">Provider rating</div><span className="flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-gold-400 text-gold-400" /> {pstats.rating} from {pstats.ratings} job{pstats.ratings > 1 ? "s" : ""}</span></div>}
            {j.rating && <div><div className="label">Rating for this job</div><span className="text-gold-500">{"★".repeat(j.rating)}<span className="text-stone-300">{"★".repeat(5 - j.rating)}</span></span>{j.review && <div className="text-stone-500">“{j.review}”</div>}</div>}
          </div>

          {canAssign && (
            <form action={assignProvider} className="card space-y-3">
              {hidden}
              <div className="h2">{j.providerId ? "Reassign provider" : "Assign a provider"}</div>
              {top.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-800"><Sparkles className="h-3.5 w-3.5 text-gold-500" /> Best matches</div>
                  {top.map((p, i) => (
                    <label key={p.id} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 p-2.5 text-sm has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50">
                      <input type="radio" name="providerId" value={p.id} defaultChecked={i === 0} className="mt-1 accent-brand-700" />
                      <span className="min-w-0"><span className="font-semibold text-stone-800">{p.name}</span><span className="block text-xs text-stone-500">{p.reasons.join(" · ")}</span></span>
                    </label>
                  ))}
                </div>
              )}
              {ranked.length > top.length && (
                <select name="providerIdOther" aria-label="Another provider" className="input" defaultValue="" required={top.length === 0}>
                  <option value="">{top.length ? "Or choose someone else…" : "Choose provider…"}</option>
                  {ranked.filter((p) => !top.some((t) => t.id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}{p.category ? "" : " (other trade)"}{p.rating ? ` ★${p.rating}` : ""}</option>)}
                </select>
              )}
              {ranked.length === 0 && <p className="muted">No approved providers yet.</p>}
              {ranked.length > 0 && <Submit className="btn-primary w-full">Assign</Submit>}
            </form>
          )}

          {j.repeat && !["done", "cancelled"].includes(j.status) && (viewer.role === "manager" || viewer.id === j.requesterId) && (
            <form action={stopRepeat}>{hidden}<ConfirmSubmit message="Keep this visit but book no more after it?" className="btn-outline w-full">Stop regular visits</ConfirmSubmit></form>
          )}
          {canCancel && !["done", "cancelled"].includes(j.status) && (
            <form action={cancelJob}>{hidden}<ConfirmSubmit message={j.repeat ? "Cancel this visit and the regular visits after it?" : "Cancel this request?"} className="btn-ghost w-full text-maroon-600">Cancel this request</ConfirmSubmit></form>
          )}
          {canCancel && ["done", "cancelled"].includes(j.status) && (
            <form action={reopenJob}>{hidden}<Submit className="btn-outline w-full">{j.status === "done" ? "Not fixed? Reopen" : "Reopen"}</Submit></form>
          )}
        </aside>
      </div>
    </div>
  );
}

export const jobsFor = {
  tenant: (u: User): Prisma.JobWhereInput => ({ requesterId: u.id }),
  landlord: (u: User): Prisma.JobWhereInput => ({ OR: [{ landlordId: u.id }, { requesterId: u.id }] }),
  provider: (u: User): Prisma.JobWhereInput => ({ providerId: u.id }),
};
