import { SITE } from "@/lib/seo";
import { db, SERVICE_CATEGORIES } from "@/db";
import { getUser } from "@/lib/auth";
import { isUniqueViolation } from "@/lib/validate";
import { activeTenancy, fileRepair, type Category, type Priority } from "@/lib/repairs";
import { bookViewing } from "@/lib/viewings";
import { sendSaleEnquiry } from "@/app/sale-actions";

/**
 * Things people did without a connection arrive here from the phone's outbox (lib/offline-idb.ts), sent by the
 * app or by the service worker's background sync, possibly more than once. Each item has a key made on the phone:
 * the first arrival claims it and does the work; a repeat gets the same answer and creates nothing new.
 * Answers: 200 { id? } done · 4xx { error } can't be done (shown to the person) · 503 try again later.
 */
type Done = { id?: number } | { error: string; status?: number };

async function handle(kind: string, fd: FormData): Promise<Done> {
  const u = await getUser();
  if (kind === "repair") {
    if (!u || u.role !== "tenant") return { error: "Sign in as a tenant to send this report", status: 401 };
    const lease = await activeTenancy(u.id);
    if (!lease) return { error: "You need an active lease to report a repair", status: 409 };
    const title = String(fd.get("title") ?? "").trim(), description = String(fd.get("description") ?? "").trim();
    if (!title || title.length > 120) return { error: "The title is missing or too long" };
    if (!description || description.length > 3000) return { error: "The description is missing or too long" };
    const c = String(fd.get("category") ?? ""), p = String(fd.get("priority") ?? "");
    const category: Category = (SERVICE_CATEGORIES as readonly string[]).includes(c) ? (c as Category) : "Other";
    const priority: Priority = p === "low" || p === "urgent" ? p : "normal";
    return { id: await fileRepair(u.id, lease, { title, description, category, priority, photo: fd.get("photo") }) };
  }
  if (kind === "viewing") {
    if (!u) return { error: "Sign in to request a viewing", status: 401 };
    return bookViewing(u, fd);
  }
  if (kind === "enquiry") {
    const r = await sendSaleEnquiry(undefined, fd);
    return r?.ok ? {} : { error: r?.error ?? "The enquiry couldn't be sent" };
  }
  return { error: "Unknown request" };
}

export async function POST(req: Request) {
  // Only from CasaVilla's own pages (the session cookie is also SameSite).
  // Compared with the address people actually use (the Host header, or APP_URL), never req.url: behind Railway's
  // proxy that's the internal localhost:8080.
  const origin = req.headers.get("origin");
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  const from = (() => { try { return origin ? new URL(origin).host : null; } catch { return "?"; } })();
  if (from && ![host, new URL(SITE).host].includes(from)) return Response.json({ error: "Not allowed" }, { status: 403 });
  let fd: FormData;
  try { fd = await req.formData(); } catch { return Response.json({ error: "This couldn't be read" }, { status: 400 }); }
  const key = String(fd.get("key") ?? ""), kind = String(fd.get("kind") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(key)) return Response.json({ error: "Missing key" }, { status: 400 });

  const me = await getUser();
  // Claim the key first, so two copies arriving together can't both do the work.
  try {
    await db.outboxReceipt.create({ data: { key, kind, userId: me?.id ?? null } });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const seen = await db.outboxReceipt.findUnique({ where: { key } });
    // Already handled: same answer. Still being handled by the other copy: try again shortly.
    return seen && seen.createdAt.getTime() < Date.now() - 60_000 || seen?.resultId != null
      ? Response.json({ id: seen?.resultId ?? undefined, repeat: true })
      : Response.json({ error: "Busy, try again" }, { status: 503 });
  }
  try {
    const r = await handle(kind, fd);
    if ("error" in r) {
      await db.outboxReceipt.delete({ where: { key } }).catch(() => {});
      return Response.json({ error: r.error }, { status: r.status ?? 400 });
    }
    if (r.id) await db.outboxReceipt.update({ where: { key }, data: { resultId: r.id } });
    return Response.json({ id: r.id });
  } catch (e) {
    await db.outboxReceipt.delete({ where: { key } }).catch(() => {});
    console.error("outbox", kind, e);
    return Response.json({ error: "Server error, will retry" }, { status: 503 });
  }
}
