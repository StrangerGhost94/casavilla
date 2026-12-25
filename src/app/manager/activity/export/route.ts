import ExcelJS from "exceljs";
import { db } from "@/db";
import { getUser } from "@/lib/auth";
import { roleLabel } from "@/lib/nav";
import { EVENT_LABEL, METHOD_LABEL, signInWhere, signUpHow, signUpWhere, type SignInEvent } from "@/lib/sign-ins";
import { actionLabel, auditWhere, changes } from "@/lib/audit-view";

const when = (d: Date) => new Date(d.getTime() + 3 * 3600000).toISOString().slice(0, 16).replace("T", " ");
const send = async (wb: ExcelJS.Workbook, name: string) => new Response(new Uint8Array(await wb.xlsx.writeBuffer() as ArrayBuffer), {
  headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="casavilla-${name}-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    "Cache-Control": "private, no-store",
  },
});
async function sheet(title: string, name: string, columns: [string, number][], rows: string[][]) {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(title);
  ws.columns = columns.map(([header, width]) => ({ header, width }));
  ws.getRow(1).font = { bold: true };
  ws.addRows(rows);
  return send(wb, name);
}

/** The filtered audit trail as an Excel file (up to 20,000 entries). Super admins: everyone; staff: their own. */
export async function GET(req: Request) {
  const me = await getUser();
  if (!me || me.role !== "manager") return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const date = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const view = q.get("view"), text = q.get("q")?.trim().slice(0, 80) || undefined, from = date(q.get("from")), to = date(q.get("to"));
  if (view === "signups") {
    if (!me.superAdmin) return new Response("Not found", { status: 404 });
    const people = await db.user.findMany({ where: signUpWhere({ q: text, from, to, role: q.get("role") ?? undefined }), orderBy: { createdAt: "desc" }, take: 20000, select: { id: true, name: true, businessName: true, role: true, superAdmin: true, status: true, phone: true, email: true, createdAt: true } });
    const how = await signUpHow(people.map((p) => p.id));
    return sheet("Sign-ups", "sign-ups", [["Joined (Kampala)", 18], ["Name", 26], ["Business", 26], ["Account", 18], ["Status", 12], ["Phone", 17], ["Email", 30], ["How", 38]],
      people.map((p) => [when(p.createdAt), p.name, p.businessName ?? "", roleLabel(p), p.status, p.phone, p.email ?? "", how.get(p.id) ?? ""]));
  }
  if (view === "signins") {
    const rows = await db.signIn.findMany({
      where: signInWhere({ userId: me.superAdmin ? Number(q.get("who")) || undefined : me.id, q: me.superAdmin ? text : undefined, from, to, failed: q.get("failed") === "1", office: q.get("office") === "1" }),
      orderBy: { createdAt: "desc" }, take: 20000, include: { user: { select: { name: true, role: true, superAdmin: true } } },
    });
    return sheet("Sign-ins", "sign-ins", [["When (Kampala)", 18], ["Who", 26], ["Account", 18], ["What", 40], ["How", 28], ["Device", 28], ["Network", 22]],
      rows.map((r) => [when(r.createdAt), r.user?.name ?? `No matching account${r.tried ? ` (typed ${r.tried})` : ""}`, r.user ? roleLabel(r.user) : "", EVENT_LABEL[r.event as SignInEvent], METHOD_LABEL[r.method ?? ""] ?? "", r.device ?? "", r.ip ?? ""]));
  }
  const where = auditWhere({
    actorId: me.superAdmin ? Number(q.get("who")) || undefined : me.id,
    q: q.get("q")?.trim().slice(0, 80) || undefined, from: date(q.get("from")), to: date(q.get("to")), signed: q.get("signed") === "1", all: q.get("all") === "1",
  });
  const rows = await db.auditLog.findMany({ where, orderBy: { seq: "asc" }, take: 20000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Audit trail");
  ws.columns = [
    { header: "No.", key: "seq", width: 8 }, { header: "When (Kampala)", key: "when", width: 18 }, { header: "Who", key: "who", width: 22 },
    { header: "Level", key: "role", width: 13 }, { header: "What", key: "what", width: 28 }, { header: "Record", key: "rec", width: 14 },
    { header: "Details", key: "detail", width: 40 }, { header: "Reason", key: "reason", width: 30 }, { header: "Signed", key: "signed", width: 8 },
    { header: "Changes", key: "changes", width: 50 }, { header: "Hash", key: "hash", width: 20 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow({
      seq: Number(r.seq ?? 0), when: when(r.createdAt),
      who: r.actorName ?? "System", role: r.actorRole ?? "", what: actionLabel(r.action, r.entity), rec: r.entityId ? `${r.entity} #${r.entityId}` : r.entity,
      detail: r.detail ?? "", reason: r.reason ?? "", signed: r.signed ? "Yes" : "", changes: changes(r.before, r.after).map((d) => `${d.field}: ${d.from} → ${d.to}`).join("; "),
      hash: (r.hash ?? "").slice(0, 16),
    });
  }
  return send(wb, "audit-trail");
}
