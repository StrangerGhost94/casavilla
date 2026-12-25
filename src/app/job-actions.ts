"use server";
import { revalidatePath } from "next/cache";
import { db, type Job, type User } from "@/db";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { notify, notifyManagers } from "@/lib/notify";
import { fmtDate, kampalaToday, ugx, ymd } from "@/lib/format";
import { nextVisitDate, priceJob, type PriceDetail, type Repeat, type Slot } from "@/lib/service-pricing";
import { FRESH_TRACK, tasksOf } from "@/lib/job-track";
import { fail } from "@/lib/flash";
import { audit } from "@/lib/audit";
import { canMove, JOB_FLOW, JOB_LABEL, payerOf } from "@/lib/rules";
import { trailFor } from "@/lib/geo";
import { id, int, optInt, reqText, text } from "@/lib/validate";

async function loadJob(fd: FormData) {
  const u = await requireUser();
  if (u.role === "landlord") return fail("The CasaVilla office handles repairs — contact them"); // owners only see costs on statements
  const job = await db.job.findUnique({ where: { id: id(fd, "jobId") } });
  if (!job) return fail("Job not found");
  return { u, job };
}

const isParty = (u: User, j: Job) =>
  u.role === "manager" || j.requesterId === u.id || j.providerId === u.id;
/** Can approve quotes, assign, cancel: CasaVilla, or a tenant paying for it themselves (never the owner — the office acts for them). */
const isOwner = (u: User, j: Job) => u.role === "manager" || (payerOf(j) === u.id && j.landlordId !== u.id);

const linkFor = (role: string, jid: number) =>
  ({ tenant: `/tenant/requests/${jid}`, landlord: `/landlord/maintenance/${jid}`, provider: `/provider/jobs/${jid}`, manager: `/manager/jobs/${jid}`, caretaker: `/caretaker/repairs/${jid}` })[role]!;

async function tellParties(j: Pick<Job, "id" | "requesterId" | "landlordId" | "providerId">, actor: User, msg: string) {
  const ids = [...new Set([j.requesterId, j.providerId].filter((x): x is number => !!x && x !== actor.id))];
  const people = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, role: true } });
  // Quote answers, cancellations and changes reach a provider's Telegram too.
  for (const p of people) await notify(p.id, msg, linkFor(p.role, j.id), { important: p.role === "provider" });
}

const who = (u: User) => u.businessName || u.name;
function refresh() { revalidatePath("/", "layout"); }

/**
 * The only way a job changes status: checks the move is allowed, applies it only if nobody else changed the job
 * in the meantime, and writes a timeline entry.
 */
async function move(job: Job, to: string, actor: User, note: string, data: Prisma.JobUncheckedUpdateInput = {}) {
  if (!canMove(JOB_FLOW, job.status, to)) return fail(`Can't do that while the job is "${JOB_LABEL[job.status] ?? job.status}"`);
  const done = await db.job.updateMany({ where: { id: job.id, status: job.status, updatedAt: job.updatedAt }, data: { ...data, status: to } as Prisma.JobUncheckedUpdateManyInput });
  if (done.count === 0) return fail("Someone else just updated this job — please check the latest status");
  await db.jobNote.create({ data: { jobId: job.id, authorId: actor.id, body: note, system: true } });
  await audit(actor.id, `job.${to}`, "job", job.id, note);
}

/** A price list and a regular booking belong to one provider: with somebody else the price is agreed again. */
const NO_PRICE = { priceDetail: Prisma.DbNull, tasks: Prisma.DbNull, repeat: null };
const detailOf = (j: Job) => j.priceDetail as PriceDetail | null;
const unticked = (j: Job) => (tasksOf(j).length ? { tasks: tasksOf(j).map((t) => ({ ...t, done: false })) } : {});

/** A step on the way that doesn't change the job's status (on the way, arrived): shown on the road map and told to the customer. */
async function step(job: Job, u: User, note: string, tell: string, data: Prisma.JobUpdateManyMutationInput) {
  const done = await db.job.updateMany({ where: { id: job.id, status: job.status, updatedAt: job.updatedAt }, data });
  if (!done.count) return fail("Someone else just updated this job — please check the latest status");
  await db.jobNote.create({ data: { jobId: job.id, authorId: u.id, body: note, system: true } });
  await tellParties(job, u, tell);
}

/** Books the next regular visit once this one is finished, at the same agreed prices. Only ever one per visit. */
async function bookNextVisit(job: Job) {
  const d = detailOf(job);
  if (!job.repeat || !d || !job.serviceId || !job.providerId || !job.scheduledFor) return;
  if (await db.job.findUnique({ where: { repeatOfId: job.id }, select: { id: true } })) return;
  const svc = await db.service.findFirst({ where: { id: job.serviceId, active: true, providerId: job.providerId, provider: { status: "active" } } });
  const slot = (job.slot ?? "morning") as Slot;
  const r = svc ? priceJob(job.category, d.pricing, d.choices, { sameDay: false, slot }) : null;
  if (!r?.ok) { await notify(job.requesterId, `Your regular "${job.title}" has stopped: the provider no longer offers it. You can book another one.`, "/services"); return; }
  const day = nextVisitDate(ymd(job.scheduledFor), job.repeat as Repeat, kampalaToday());
  const next = await db.job.create({ data: {
    requesterId: job.requesterId, providerId: job.providerId, serviceId: job.serviceId, category: job.category, title: job.title, description: job.description,
    propertyId: job.propertyId, unitId: job.unitId, landlordId: job.landlordId, locationId: job.locationId, status: "assigned", assignedAt: new Date(),
    scheduledFor: new Date(`${day}T00:00:00Z`), slot, repeat: job.repeat, repeatOfId: job.id, quote: r.total,
    priceDetail: { ...d, lines: r.lines, agreed: r.total }, tasks: r.work.map((label) => ({ label, done: false })),
    notes: { create: { authorId: job.requesterId, body: `Next regular visit, ${fmtDate(day)}, for ${ugx(r.total)}`, system: true } },
  } });
  const who = await db.user.findUniqueOrThrow({ where: { id: job.requesterId }, select: { role: true } });
  await notify(job.providerId, `Next regular visit: ${job.title}, ${fmtDate(day)}, ${ugx(r.total)}. Please accept or decline.`, `/provider/jobs/${next.id}`, { important: true });
  await notify(job.requesterId, `Your next "${job.title}" is booked for ${fmtDate(day)}. You can cancel it any time.`, linkFor(who.role, next.id));
}

export async function stopRepeat(fd: FormData) {
  const { u, job } = await loadJob(fd);
  if (job.requesterId !== u.id && u.role !== "manager") return fail("Not allowed");
  if (!job.repeat || ["done", "cancelled"].includes(job.status)) return fail("This job doesn't repeat");
  await step(job, u, `${who(u)} stopped the regular visits. This visit still goes ahead`, `"${job.title}": this visit goes ahead, and no more follow after it.`, { repeat: null });
  refresh();
}

/** The provider ticks one thing off (or back on). One statement, so quick taps can't overwrite each other. */
export async function tickTask(fd: FormData) {
  const { u, job } = await loadJob(fd);
  if (u.role !== "provider" || job.providerId !== u.id) return fail("Not allowed");
  const i = await int(fd, "i", "a task", { min: 0, max: 100 });
  if (job.status !== "in_progress" || !tasksOf(job)[i]) return fail("Start work first, then tick things off");
  const on = fd.get("on") === "1";
  await db.$executeRaw`UPDATE jobs SET tasks = jsonb_set(tasks, ARRAY[${String(i)}::text, 'done'], to_jsonb(${on}::boolean)), updated_at = ${new Date()} WHERE id = ${job.id} AND provider_id = ${u.id} AND status = 'in_progress'`;
  refresh();
}

export async function addNote(fd: FormData) {
  const { u, job } = await loadJob(fd);
  if (!isParty(u, job)) return fail("Not allowed");
  const body = await reqText(fd, "body", "a message", { max: 2000 });
  await db.jobNote.create({ data: { jobId: job.id, authorId: u.id, body } });
  await db.job.update({ where: { id: job.id }, data: { updatedAt: new Date() } });
  await tellParties(job, u, `${who(u)} on "${job.title}": ${body.length > 80 ? body.slice(0, 77) + "…" : body}`);
  refresh();
}

export async function assignProvider(fd: FormData) {
  const { u, job } = await loadJob(fd);
  if (u.role !== "manager") return fail("Not allowed");
  const providerId = id(fd, "providerIdOther") || id(fd, "providerId");
  const p = await db.user.findFirst({ where: { id: providerId, role: "provider", status: "active" } });
  if (!p) return fail("Choose an approved provider");
  if (p.id === job.providerId && ["assigned", "quoted", "accepted", "in_progress"].includes(job.status)) return fail(`${who(p)} is already on this job`);
  const previous = job.providerId;
  await move(job, "assigned", u, `${who(u)} assigned ${who(p)}`, { providerId, quote: null, assignedAt: new Date(), ...FRESH_TRACK, ...(previous !== providerId ? NO_PRICE : {}) });
  const place = job.locationId ? (await trailFor(job.locationId)).filter((c) => !["country", "region"].includes(c.level)).slice(-2).map((c) => c.name).reverse().join(", ") : "";
  await notify(providerId, `New job${job.priority === "urgent" ? " (URGENT)" : ""}: ${job.title}${place ? ` in ${place}` : ""}. Please accept or decline.`, `/provider/jobs/${job.id}`, { important: true });
  if (previous && previous !== providerId) await notify(previous, `You've been taken off "${job.title}".`, `/provider/jobs`, { important: true });
  await tellParties({ ...job, providerId: null }, u, `${who(p)} was assigned to "${job.title}"`);
  refresh();
}

export async function providerRespond(fd: FormData) {
  const { u, job } = await loadJob(fd);
  if (u.role !== "provider" || job.providerId !== u.id) return fail("Not allowed");
  const action = String(fd.get("action"));
  const detail = detailOf(job);
  if (action === "accept") {
    if (job.status !== "assigned") return fail("This job isn't waiting for your answer");
    const asked = await optInt(fd, "quote", "your quote", { min: 0, max: 200_000_000 });
    const payer = payerOf(job);
    // Booked at your own listed price: the customer has already agreed to it. A different price is a quote.
    const quote = detail && (!asked || asked === detail.agreed) ? null : asked;
    // A quote needs the payer's OK before work starts; without one the job is simply accepted.
    if (quote && payer !== u.id) {
      await move(job, "quoted", u, `${who(u)} quoted ${ugx(quote)}`, { quote });
      await tellParties(job, u, `${who(u)} quoted ${ugx(quote)} for "${job.title}". Approve it so work can start.`);
    } else {
      await move(job, "accepted", u, `${who(u)} accepted the job`, { quote: detail ? detail.agreed : quote, acceptedAt: new Date() });
      await tellParties(job, u, `${who(u)} accepted "${job.title}"`);
    }
  } else if (action === "decline") {
    // Pulling out after accepting needs a reason: the customer was counting on it.
    if (job.status !== "assigned" && job.status !== "accepted") return fail("You can't decline this job any more");
    const reason = await text(fd, "reason", "a reason", { optional: job.status === "assigned", max: 300 });
    await move(job, "open", u, `${who(u)} declined${reason ? `: ${reason}` : ""}`, { providerId: null, quote: null, assignedAt: null, ...FRESH_TRACK, ...NO_PRICE });
    await tellParties(job, u, `${who(u)} can't do "${job.title}". CasaVilla will find another provider.`);
    await notifyManagers(`${who(u)} declined "${job.title}". Please assign another provider.`, `/manager/jobs/${job.id}`);
  } else if (action === "onway") {
    if (job.status !== "accepted" || job.arrivedAt) return fail("Accept the job first");
    const eta = await int(fd, "eta", "how long it takes", { min: 5, max: 600 });
    await step(job, u, `${who(u)} is on the way, about ${eta} minutes`, `${who(u)} is on the way for "${job.title}", about ${eta} minutes.`, { onWayAt: new Date(), etaMinutes: eta });
  } else if (action === "arrived") {
    if (job.status !== "accepted" || job.arrivedAt) return fail("Accept the job first");
    await step(job, u, `${who(u)} arrived`, `${who(u)} has arrived for "${job.title}".`, { arrivedAt: new Date() });
  } else if (action === "requote") {
    // More work than was booked, or the price after a look: nothing changes until the customer agrees.
    if (!detail || !["accepted", "in_progress"].includes(job.status)) return fail("You can't change the price now");
    const quote = await int(fd, "quote", "the new price", { min: 1000, max: 200_000_000 });
    if (quote === job.quote) return fail("That is already the agreed price");
    const why = await reqText(fd, "why", "what the price is for", { max: 300 });
    await move(job, "quoted", u, `${who(u)} asked for ${ugx(quote)}: ${why}`, { quote });
    await tellParties(job, u, `${who(u)} sent a price of ${ugx(quote)} for "${job.title}": ${why}. Please approve it or say no.`);
  } else if (action === "start") {
    if (job.status !== "accepted") return fail("Accept the job first");
    await move(job, "in_progress", u, `${who(u)} started work`, { startedAt: new Date(), arrivedAt: job.arrivedAt ?? new Date() });
    await tellParties(job, u, `Work has started on "${job.title}"`);
  } else if (action === "done") {
    const finalCost = await optInt(fd, "cost", "the final cost", { min: 0, max: 200_000_000 });
    if (detail && finalCost != null && finalCost > detail.agreed) return fail(`The agreed price is ${ugx(detail.agreed)}. For more work, send a new price first`);
    if (finalCost != null && job.quote != null && finalCost > job.quote * 1.2) {
      return fail(`The final cost is more than 20% above the approved quote (${ugx(job.quote)}). Send a new quote as a message first.`);
    }
    const cost = finalCost ?? job.quote;
    await move(job, "done", u, `${who(u)} marked the job as done${cost != null ? ` — ${ugx(cost)}` : ""}`, { completedAt: new Date(), quote: cost });
    // Repairs the landlord pays for go straight onto their monthly statement as an expense.
    if (cost && job.landlordId && payerOf(job) === job.landlordId) {
      const data = { landlordId: job.landlordId, propertyId: job.propertyId, unitId: job.unitId, category: "Repairs & maintenance", description: `${job.title} (${who(u)})`, amount: cost, spentOn: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"), createdById: u.id, status: "approved" };
      await db.expense.upsert({ where: { jobId: job.id }, create: { ...data, jobId: job.id }, update: data });
    }
    await bookNextVisit(job);
    await tellParties(job, u, `"${job.title}" is done. Please check the work and rate ${who(u)}.`);
  } else return fail("Unknown action");
  refresh();
}

export async function decideQuote(fd: FormData) {
  const { u, job } = await loadJob(fd);
  if (!isOwner(u, job)) return fail("Only the person paying for this job can approve the quote");
  if (job.status !== "quoted") return fail("There's no quote waiting for approval");
  const detail = detailOf(job);
  const back = job.startedAt ? "in_progress" : "accepted";
  if (fd.get("decision") === "approve") {
    await move(job, back, u, `${who(u)} approved the quote of ${ugx(job.quote)}`, { acceptedAt: job.acceptedAt ?? new Date(), ...(detail ? { priceDetail: { ...detail, agreed: job.quote ?? detail.agreed, needsQuote: false } } : {}) });
    await tellParties(job, u, `Your quote of ${ugx(job.quote)} for "${job.title}" was approved — you can start.`);
  } else if (detail && job.acceptedAt) {
    // A new price was refused: what was agreed before still stands.
    await move(job, back, u, `${who(u)} said no to ${ugx(job.quote)}. The agreed price stays ${ugx(detail.agreed)}`, { quote: detail.agreed });
    await tellParties(job, u, `The new price for "${job.title}" wasn't approved. The agreed price stays ${ugx(detail.agreed)}.`);
  } else {
    await move(job, "assigned", u, `${who(u)} turned down the quote of ${ugx(job.quote)}`, { quote: detail?.agreed ?? null });
    await tellParties(job, u, `The quote for "${job.title}" wasn't approved. Send a revised quote or decline the job.`);
  }
  refresh();
}

export async function cancelJob(fd: FormData) {
  const { u, job } = await loadJob(fd);
  const can = u.role === "manager" || job.requesterId === u.id;
  if (!can) return fail("Not allowed");
  if (job.status === "in_progress" && u.role !== "manager") return fail("Work has already started — ask CasaVilla to cancel");
  const reason = await text(fd, "reason", "a reason", { optional: true, max: 300 });
  await move(job, "cancelled", u, `${who(u)} cancelled the request${reason ? `: ${reason}` : ""}`);
  await tellParties(job, u, `"${job.title}" was cancelled`);
  refresh();
}

export async function reopenJob(fd: FormData) {
  const { u, job } = await loadJob(fd);
  const can = u.role === "manager" || job.requesterId === u.id;
  if (!can) return fail("Not allowed");
  const provider = job.providerId ? await db.user.findFirst({ where: { id: job.providerId, status: "active" } }) : null;
  const to = provider ? "assigned" : "open";
  await move(job, to, u, `${who(u)} reopened the job${job.status === "done" ? " — the problem isn't fixed" : ""}`, { providerId: provider?.id ?? null, completedAt: null, rating: null, review: null, assignedAt: provider ? new Date() : null, ...FRESH_TRACK, ...(provider ? unticked(job) : NO_PRICE) });
  await db.expense.deleteMany({ where: { jobId: job.id } });
  await tellParties(job, u, `"${job.title}" was reopened`);
  refresh();
}

export async function rateJob(fd: FormData) {
  const { u, job } = await loadJob(fd);
  if (job.status !== "done" || !job.providerId) return fail("You can rate a job once it's done");
  if (job.requesterId !== u.id && u.role !== "manager") return fail("Only the person who asked for it can rate this job");
  if (job.rating) return fail("This job has already been rated");
  const rating = await int(fd, "rating", "a rating", { min: 1, max: 5 });
  const review = await text(fd, "review", "your review", { optional: true, max: 500 });
  const done = await db.job.updateMany({ where: { id: job.id, rating: null }, data: { rating, review } });
  if (done.count) {
    await db.jobNote.create({ data: { jobId: job.id, authorId: u.id, body: `${who(u)} rated the work ${"★".repeat(rating)}${review ? ` — "${review}"` : ""}`, system: true } });
    await notify(job.providerId, `You got ${rating}★ for "${job.title}"${review ? `: "${review}"` : ""}`, `/provider/jobs/${job.id}`);
    await audit(u.id, "job.rated", "job", job.id, `${rating}★`);
  }
  refresh();
}
