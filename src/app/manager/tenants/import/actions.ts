"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/db";
import { notify } from "@/lib/notify";
import { closeDeadRequests } from "@/lib/closing";
import { checkSignature } from "@/lib/signature";
import { addTenant, checkRows, inviteTenant, rawRows, readSheet, type CheckedRow, type RawRow } from "@/lib/tenant-import";

export type SheetState = { error?: string; raw?: RawRow[]; rows?: Omit<CheckedRow, "data">[]; invites?: number; at?: number } | undefined;
export type AddState = { error?: string; added?: { leaseId: number; name: string; where: string }[]; failed?: { row: number; name: string; why: string }[]; left?: number; emailed?: number } | undefined;

/** Step 2: read the file and show what would happen. Nothing is saved. */
export async function checkSheet(_: SheetState, fd: FormData): Promise<SheetState> {
  await requireUser("manager");
  const f = fd.get("file");
  if (!(f instanceof File)) return { error: "Choose the Excel file you filled in" };
  const sheet = await readSheet(f);
  if ("error" in sheet) return { error: sheet.error };
  const checked = await checkRows(sheet.rows);
  return {
    raw: sheet.rows, at: Date.now(), invites: checked.filter((r) => r.status === "ready" && !r.data!.userId && r.data!.email).length,
    rows: checked.map((r) => ({ row: r.row, status: r.status, name: r.name, phone: r.phone, where: r.where, problems: r.problems, notes: r.notes, terms: r.terms })),
  };
}

/** Step 3: signed. Every row is checked again, because things may have changed since it was shown. */
export async function addFromSheet(_: AddState, fd: FormData): Promise<AddState> {
  const me = await requireUser("manager");
  let json: unknown = null;
  try { json = JSON.parse(String(fd.get("rows") || "")); } catch { /* handled below */ }
  const raw = rawRows.safeParse(json);
  if (!raw.success) return { error: "Something went wrong with the sheet. Upload it again" };
  const invite = fd.get("invite");
  if (invite !== "yes" && invite !== "no") return { error: "Choose whether to email the tenants" };
  const sign = await checkSignature(fd, me);
  if ("error" in sign) return { error: sign.error };

  const rows = await checkRows(raw.data);
  const added: { leaseId: number; name: string; where: string }[] = [], failed: { row: number; name: string; why: string }[] = [];
  const perLandlord = new Map<number, number>();
  let emailed = 0;
  for (const r of rows) {
    if (r.status !== "ready") continue;
    const done = await addTenant(r, me, sign.reason);
    if ("error" in done) { failed.push({ row: r.row, name: r.name, why: done.error }); continue; }
    added.push({ leaseId: done.leaseId, name: r.name, where: r.where });
    perLandlord.set(r.data!.landlordId, (perLandlord.get(r.data!.landlordId) ?? 0) + 1);
    if (invite === "yes" && done.invite && await inviteTenant(done.tenantId)) emailed++;
  }
  for (const r of rows) if (r.status === "problem") failed.push({ row: r.row, name: r.name, why: r.problems.join(". ") });
  if (!added.length) return { error: "No tenants were added. Upload the sheet again to see why" };

  await closeDeadRequests(); // viewings of the units just filled
  for (const [landlordId, n] of perLandlord) await notify(landlordId, `CasaVilla added ${n} tenant${n === 1 ? "" : "s"} to your properties.`, "/landlord/tenants");
  await audit(me.id, "tenants.imported", "lease", null, `${added.length} added from Excel${failed.length ? `, ${failed.length} left out` : ""}${emailed ? `, ${emailed} emailed` : ""}`, db, { reason: sign.reason, signed: true });
  // The draft agreements are PDFs, so they are made once the answer is on screen.
  after(async () => {
    const { saveAgreementSnapshot } = await import("@/lib/agreement");
    for (const a of added) await saveAgreementSnapshot(a.leaseId, me.id, "added from Excel");
  });
  revalidatePath("/manager", "layout");
  return { added, failed, emailed };
}
