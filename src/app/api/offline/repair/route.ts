import { getUser } from "@/lib/auth";
import { SERVICE_CATEGORIES } from "@/db";
import { activeTenancy, fileRepair, type Category, type Priority } from "@/lib/repairs";

/**
 * A repair report written while offline (components/OfflineRepair.tsx) arrives here once the phone is back online.
 * Same checks and outcome as the report form, answered with JSON instead of a page.
 */
export async function POST(req: Request) {
  // Only from CasaVilla's own pages (the session cookie is also SameSite).
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return Response.json({ error: "Not allowed" }, { status: 403 });

  const u = await getUser();
  if (!u || u.role !== "tenant") return Response.json({ error: "Sign in as a tenant to send this report" }, { status: 401 });
  const lease = await activeTenancy(u.id);
  if (!lease) return Response.json({ error: "You need an active lease to report a repair" }, { status: 409 });

  let fd: FormData;
  try { fd = await req.formData(); } catch { return Response.json({ error: "The report could not be read" }, { status: 400 }); }
  const title = String(fd.get("title") ?? "").trim();
  const description = String(fd.get("description") ?? "").trim();
  if (!title || title.length > 120) return Response.json({ error: "The title is missing or too long" }, { status: 400 });
  if (!description || description.length > 3000) return Response.json({ error: "The description is missing or too long" }, { status: 400 });
  const c = String(fd.get("category") ?? "");
  const category: Category = (SERVICE_CATEGORIES as readonly string[]).includes(c) ? (c as Category) : "Other";
  const p = String(fd.get("priority") ?? "");
  const priority: Priority = p === "low" || p === "urgent" ? p : "normal";

  const id = await fileRepair(u.id, lease, { title, description, category, priority, photo: fd.get("photo") });
  return Response.json({ id });
}
