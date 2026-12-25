import "server-only";
import ExcelJS from "exceljs";
import { z } from "zod";
import { db, type User } from "@/db";
import { audit } from "./audit";
import { ensureCharges } from "./billing";
import { dateOnly, fmtDate, isEmail, isUgPhone, kampalaToday, normalizePhone, ugx, ymd } from "./format";
import { emailHtml, queueEmail } from "./mail";
import { notify } from "./notify";
import { SITE } from "./seo";
import { isUniqueViolation } from "./validate";

/**
 * Adding tenants from Excel. The office downloads a sheet that already lists the empty units, fills in who lives
 * there, and uploads it. Every row is checked and shown before anything is saved, and checked again when it is.
 * Months before "Charge rent from" were settled outside the app; anything still owed goes in "Old rent owed".
 */
export const MAX_ROWS = 200;
/** Never matches a password: the tenant chooses one with "Forgot password", which goes to their own email. */
export const NO_PASSWORD = "none";

const COLUMNS = [
  { key: "property", header: "Property", width: 26, need: true, help: "Already filled in. Don't change it." },
  { key: "unit", header: "Unit", width: 14, need: true, help: "Already filled in. Don't change it." },
  { key: "name", header: "Tenant name", width: 26, need: true, help: "Full name, as on their ID." },
  { key: "phone", header: "Phone", width: 17, need: true, help: "Their own Ugandan number, e.g. 0772 123 456." },
  { key: "email", header: "Email", width: 28, help: "They need one to sign in. You can leave it empty and add it later on their page." },
  { key: "rent", header: "Monthly rent (UGX)", width: 19, money: true, help: "Already filled in. Change it if this tenant pays a different rent." },
  { key: "start", header: "Charge rent from", width: 18, date: true, need: true, help: "The first month the app should charge, e.g. 1 Jan 2027. Months before it are not charged. At most a year ago." },
  { key: "end", header: "Lease ends", width: 16, date: true, help: "Leave it empty for 12 months." },
  { key: "dueDay", header: "Rent due day", width: 14, help: "Day of the month, 1 to 28. Leave it empty for the 5th." },
  { key: "deposit", header: "Deposit held (UGX)", width: 19, money: true, help: "A deposit you already hold, at most one month's rent. It's marked as paid and doesn't count as today's cash." },
  { key: "owed", header: "Old rent owed (UGX)", width: 20, money: true, help: "Rent still owed from before \"Charge rent from\". Leave it empty if there's none." },
  { key: "ref", header: "Unit code", width: 11, help: "Don't change it. It tells the app exactly which unit this is." },
] as const;
type Key = (typeof COLUMNS)[number]["key"];

const cell = z.string().max(200);
const rawSchema = z.object({ row: z.number().int().min(1).max(2_000_000), property: cell, unit: cell, name: cell, phone: cell, email: cell, rent: cell, start: cell, end: cell, dueDay: cell, deposit: cell, owed: cell, ref: cell });
/** One row as typed: every cell as text, dates as YYYY-MM-DD where Excel knew it was a date. */
export type RawRow = z.infer<typeof rawSchema>;
export const rawRows = z.array(rawSchema).max(MAX_ROWS);

export type CheckedRow = {
  row: number; status: "ready" | "done" | "problem"; name: string; phone: string; where: string;
  problems: string[]; notes: string[];
  /** The lease in one line, for the person checking. */
  terms?: string;
  data?: {
    unitId: number; landlordId: number; userId: number | null; name: string; phone: string; email: string | null;
    rent: number; start: string; end: string; dueDay: number; deposit: number; owed: number;
  };
};

/** Empty monthly units whose landlord is approved: the ones a tenant can be put in. */
const emptyUnits = { status: "vacant", mode: "long", property: { archivedAt: null, landlord: { status: "active" as const } } };
export const emptyUnitCount = () => db.unit.count({ where: emptyUnits });

export async function tenantSheet() {
  const units = await db.unit.findMany({ where: emptyUnits, select: { id: true, label: true, rent: true, property: { select: { name: true } } }, take: 5000 });
  units.sort((a, b) => a.property.name.localeCompare(b.property.name) || a.label.localeCompare(b.label, undefined, { numeric: true }));
  const wb = new ExcelJS.Workbook();
  wb.creator = "CasaVilla";
  const ws = wb.addWorksheet("Tenants", { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  ws.columns = COLUMNS.map((c) => ({
    header: c.header, key: c.key, width: c.width,
    style: { numFmt: "money" in c ? "#,##0" : "date" in c ? "d mmm yyyy" : c.key === "dueDay" || c.key === "ref" ? "0" : "@" },
  }));
  const head = ws.getRow(1);
  head.height = 22;
  COLUMNS.forEach((c, i) => {
    const h = head.getCell(i + 1);
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "need" in c ? "FF124331" : "FF6B7F76" } };
  });
  for (const u of units) {
    const r = ws.addRow({ property: u.property.name, unit: u.label, rent: u.rent || null, ref: u.id });
    for (const k of ["property", "unit", "ref"]) r.getCell(k).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0EFEA" } };
  }
  const help = wb.addWorksheet("How to fill it in");
  help.columns = [{ width: 24 }, { width: 12 }, { width: 95 }];
  help.addRow(["Column", "Needed?", "What to write"]).font = { bold: true };
  for (const c of COLUMNS) help.addRow([c.header, "need" in c ? "Yes" : "", c.help]);
  help.addRow([]);
  help.addRow(["Each row is one empty unit on CasaVilla. Fill in the rows where someone lives, and leave the others empty."]);
  help.addRow([`Up to ${MAX_ROWS} tenants at a time. If a unit is missing, add it to its property on CasaVilla first, then download the sheet again.`]);
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function asText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("").trim();
    if ("result" in v) return asText(v.result as ExcelJS.CellValue);
    if ("text" in v) return asText(v.text as ExcelJS.CellValue);
    return "";
  }
  return String(v).trim();
}

/** Reads the uploaded sheet. Rows with no tenant name and no phone are units nobody was entered for. */
export async function readSheet(file: File): Promise<{ rows: RawRow[] } | { error: string }> {
  if (!file.size) return { error: "Choose the Excel file you filled in" };
  if (file.size > 3 * 1024 * 1024) return { error: "That file is larger than 3 MB. Use the sheet you downloaded from here." };
  const bytes = await file.arrayBuffer();
  // An .xlsx file is a zip, which starts with "PK".
  if (new Uint8Array(bytes, 0, 2).join() !== "80,75") return { error: "That isn't an Excel .xlsx file. In Excel or Google Sheets, save or download it as .xlsx and try again." };
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(bytes); } catch { return { error: "That file couldn't be opened. Save it again as .xlsx and try once more." }; }

  const names = new Map<string, Key>(COLUMNS.map((c) => [squash(c.header), c.key]));
  for (const ws of wb.worksheets) {
    let cols: Map<Key, number> | null = null;
    const rows: RawRow[] = [];
    let extra = 0;
    ws.eachRow((r, n) => {
      if (!cols) {
        const found = new Map<Key, number>();
        r.eachCell((c, i) => { const k = names.get(squash(asText(c.value))); if (k && !found.has(k)) found.set(k, i); });
        if (found.has("name") && found.has("phone")) cols = found;
        return;
      }
      const at = (k: Key) => { const i = cols!.get(k); return i ? asText(r.getCell(i).value).slice(0, 200) : ""; };
      if (!at("name") && !at("phone")) return;
      if (rows.length >= MAX_ROWS) { extra++; return; }
      rows.push({ row: n, ...(Object.fromEntries(COLUMNS.map((c) => [c.key, at(c.key)])) as Record<Key, string>) });
    });
    if (!cols) continue;
    const missing = COLUMNS.filter((c) => "need" in c && !cols!.has(c.key)).map((c) => c.header);
    if (missing.length) return { error: `These columns are missing: ${missing.join(", ")}. Use the sheet you downloaded from here.` };
    if (extra) return { error: `That sheet has ${rows.length + extra} tenants. Add up to ${MAX_ROWS} at a time.` };
    if (!rows.length) return { error: "No tenants were filled in. Write a name and phone number next to the units where someone lives." };
    return { rows };
  }
  return { error: "We couldn't find the \"Tenant name\" and \"Phone\" columns. Use the sheet you downloaded from here." };
}

/** Whole shillings, or null when it isn't a number. "UGX 1,200,000/=" is fine. */
function money(s: string) {
  const t = s.replace(/^ugx/i, "").replace(/\/?=$/, "").replace(/[,\s]/g, "");
  return /^\d+(\.0+)?$/.test(t) ? Number(t) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A date as people write it here (day first), as YYYY-MM-DD. */
export function readDate(s: string): string | null {
  let y = 0, m = 0, d = 0, x: RegExpMatchArray | null;
  if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/))) [d, m, y] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[ \-/.]*([a-z]{3,9})[ \-/.,]*(\d{4})$/i))) [d, m, y] = [+x[1], MONTHS.indexOf(x[2].slice(0, 3).toLowerCase()) + 1, +x[3]];
  // A date cell that lost its date format is a day count from 1900.
  else if (/^\d{5}$/.test(s) && +s > 40000 && +s < 60000) return new Date((+s - 25569) * 86400000).toISOString().slice(0, 10);
  const out = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const t = new Date(`${out}T00:00:00Z`);
  return !m || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== out ? null : out;
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** A year on, less a day: 1 Jan 2027 → 31 Dec 2027. */
const yearFrom = (d: string) => addDays(`${+d.slice(0, 4) + 1}${d.slice(4) === "-02-29" ? "-03-01" : d.slice(4)}`, -1);
const alike = (a: string, b: string) => { const w = new Set(squash(a).split(" ")); return squash(b).split(" ").some((x) => x.length > 1 && w.has(x)); };

/** Checks every row against the app and the other rows. Changes nothing. */
export async function checkRows(raw: RawRow[]): Promise<CheckedRow[]> {
  const today = kampalaToday();
  const phones = [...new Set(raw.map((r) => normalizePhone(r.phone)))];
  const emails = [...new Set(raw.map((r) => r.email.toLowerCase()).filter(Boolean))];
  const [units, users] = await Promise.all([
    db.unit.findMany({
      where: { property: { archivedAt: null } },
      select: {
        id: true, label: true, rent: true, mode: true, status: true,
        property: { select: { name: true, landlordId: true, landlord: { select: { status: true } } } },
        leases: { where: { status: "active" }, select: { tenant: { select: { name: true, phone: true, email: true } } } },
      },
    }),
    db.user.findMany({
      where: { OR: [{ phone: { in: phones }, role: "tenant" }, { email: { in: emails } }] },
      select: { id: true, name: true, phone: true, email: true, role: true, status: true, tenantLeases: { where: { status: "active" }, select: { unit: { select: { label: true, property: { select: { name: true } } } } } } },
    }),
  ]);
  const byId = new Map(units.map((u) => [u.id, u]));
  const seen = { unit: new Map<number, number>(), phone: new Map<string, number>(), email: new Map<string, number>() };
  const first = <K,>(m: Map<K, number>, k: K, row: number) => { const was = m.get(k); if (was === undefined) m.set(k, row); return was; };

  return raw.map((r): CheckedRow => {
    const problems: string[] = [], notes: string[] = [];
    const name = r.name.replace(/\s+/g, " ").trim(), phone = normalizePhone(r.phone), email = r.email.toLowerCase() || null;
    const out = { row: r.row, name, phone: isUgPhone(phone) ? phone : r.phone, where: [r.property, r.unit].filter(Boolean).join(" · "), problems, notes };

    // The unit: by its code, or by name when the code was lost.
    const inProperty = units.filter((u) => squash(u.property.name) === squash(r.property));
    const named = inProperty.filter((u) => squash(u.label) === squash(r.unit));
    let unit = r.ref ? byId.get(Number(r.ref)) : named.length === 1 ? named[0] : undefined;
    if (r.ref && unit && !named.includes(unit)) { problems.push(`The unit code belongs to ${unit.property.name} · ${unit.label}. Download a fresh sheet, or clear the code`); unit = undefined; }
    else if (r.ref && !unit) problems.push("That unit code isn't on CasaVilla. Download a fresh sheet");
    else if (!unit) {
      problems.push(!r.property || !r.unit ? "Write the property and the unit" : named.length > 1 ? "More than one unit has this name. Use the sheet with its unit codes"
        : inProperty.length ? `${inProperty[0].property.name} has no unit called "${r.unit}"` : `There's no property called "${r.property}" on CasaVilla`);
    }
    if (unit) {
      out.where = `${unit.property.name} · ${unit.label}`;
      const there = unit.leases[0]?.tenant;
      // Uploading the same sheet again skips the people who are already in.
      if (there && there.phone === phone) return { ...out, status: "done", notes: ["Already added"], problems: [] };
      const twice = first(seen.unit, unit.id, r.row);
      if (twice) problems.push(`Row ${twice} is for the same unit`);
      if (there) problems.push(`${there.name} already lives there`);
      else if (unit.status !== "vacant") problems.push("This unit isn't empty");
      if (unit.mode === "short") problems.push("This unit is for short stays, not monthly rent");
      if (unit.property.landlord.status !== "active") problems.push("The landlord's account isn't approved yet");
    }

    if (name.length < 2) problems.push("Write the tenant's name");
    else if (name.length > 100) problems.push("The name is too long");
    if (!isUgPhone(phone)) problems.push(r.phone ? `"${r.phone}" isn't a Ugandan phone number` : "Write the phone number");
    else { const twice = first(seen.phone, phone, r.row); if (twice) problems.push(`Row ${twice} has the same phone number`); }
    if (email && (!isEmail(email) || email.length > 120)) problems.push(`"${r.email}" isn't an email address`);
    else if (email) { const twice = first(seen.email, email, r.row); if (twice) problems.push(`Row ${twice} has the same email`); }

    // Someone who already has an account keeps it, as long as it is clearly the same person.
    const mailed = email ? users.find((u) => u.email?.toLowerCase() === email) : undefined;
    const phoned = users.filter((u) => u.role === "tenant" && u.phone === phone);
    let account: (typeof users)[number] | undefined;
    if (mailed && mailed.role !== "tenant") problems.push("That email belongs to an account that isn't a tenant. Use the tenant's own email");
    else if (mailed && mailed.phone !== phone) problems.push(`That email belongs to ${mailed.name}, who has a different phone number`);
    else if (mailed) account = mailed;
    else if (phoned.length > 1) problems.push(`${phoned.length} tenants already use this phone number. Write the email of the right one`);
    else if (phoned[0]?.email && email) problems.push(`${phoned[0].name} already has an account with this phone number and another email`);
    else account = phoned[0];
    if (account && !alike(account.name, name)) problems.push(`This phone number or email belongs to ${account.name}. Check it`);
    else if (account?.status === "suspended") problems.push("Their account is suspended");
    else if (account?.tenantLeases[0]) problems.push(`They already rent ${account.tenantLeases[0].unit.property.name} · ${account.tenantLeases[0].unit.label}`);
    else if (account) notes.push(`Uses the account ${account.name} already has`);

    const amount = (s: string, what: string, max: number, blank: number) => {
      if (!s) return blank;
      const n = money(s);
      if (n === null) { problems.push(`${what} "${s}" isn't a whole number`); return blank; }
      if (n > max) { problems.push(`${what} is too high (at most ${ugx(max)})`); return blank; }
      return n;
    };
    const rent = amount(r.rent, "The rent", 500_000_000, unit?.rent ?? 0);
    if (rent < 1000 && (unit || r.rent)) problems.push("Write the monthly rent");
    // Landlord and Tenant Act 2022, s.30(2): at most one month's rent.
    const deposit = amount(r.deposit, "The deposit", 500_000_000, 0);
    if (rent >= 1000 && deposit > rent) problems.push("The deposit can be at most one month's rent (Landlord and Tenant Act)");
    const owed = amount(r.owed, "The old rent owed", 500_000_000, 0);
    const dueDay = r.dueDay ? Number(r.dueDay) : 5;
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) problems.push("The due day must be 1 to 28");

    const start = readDate(r.start);
    let end = r.end ? readDate(r.end) : null;
    if (!start) problems.push(r.start ? `"${r.start}" isn't a date. Write it like 1 Jan 2027` : "Write the date to charge rent from");
    else if (start < addDays(today, -366)) problems.push("Rent can't be charged from more than a year ago. Put older rent in \"Old rent owed\"");
    else if (start > addDays(today, 92)) problems.push("Rent can't start more than 3 months from now. Check the year");
    if (r.end && !end) problems.push(`"${r.end}" isn't a date. Write it like 31 Dec 2027`);
    if (start && !r.end) { end = yearFrom(start); if (end < addDays(today, 30)) end = yearFrom(today); }
    if (start && end) {
      const days = (Date.parse(end) - Date.parse(start)) / 86400000;
      if (end <= today) problems.push("The lease end has already passed. Write the new end date, or leave it empty");
      else if (days < 28) problems.push("The lease must be at least a month long");
      else if (days > 3680) problems.push("The lease can't be longer than 10 years");
    }
    if (!email && !account?.email) notes.push("No email, so they can't sign in yet");
    if (problems.length || !unit || !start || !end) return { ...out, status: "problem", notes: [] };
    if (owed) notes.push(`${ugx(owed)} old rent owed`);
    if (deposit) notes.push(`${ugx(deposit)} deposit held`);
    return {
      ...out, status: "ready",
      terms: `${ugx(rent)} a month from ${fmtDate(start)}, due on day ${dueDay}. Lease ends ${fmtDate(end)}`,
      data: { unitId: unit.id, landlordId: unit.property.landlordId, userId: account?.id ?? null, name, phone, email: email ?? account?.email ?? null, rent, start, end, dueDay, deposit, owed },
    };
  });
}

/** Adds one checked tenant: account, lease and opening balance together, or nothing at all. */
export async function addTenant(row: CheckedRow, me: User, reason: string): Promise<{ leaseId: number; tenantId: number; invite: boolean } | { error: string }> {
  const d = row.data!;
  let made;
  try {
    made = await db.$transaction(async (tx) => {
      const claimed = await tx.unit.updateMany({ where: { id: d.unitId, status: "vacant" }, data: { status: "occupied", listed: false } });
      if (!claimed.count) throw new Error("UNIT_TAKEN");
      const tenant = d.userId
        ? await tx.user.update({ where: { id: d.userId }, data: { email: d.email } })
        : await tx.user.create({ data: { name: d.name, phone: d.phone, email: d.email, passwordHash: NO_PASSWORD, role: "tenant", status: "active" } });
      const lease = await tx.lease.create({ data: {
        unitId: d.unitId, tenantId: tenant.id, landlordId: d.landlordId, rent: d.rent, deposit: d.deposit, dueDay: d.dueDay, startDate: dateOnly(d.start), endDate: dateOnly(d.end),
      } });
      if (d.deposit) {
        // Money the landlord or the office already holds: paid, but not received today, so it stays out of the cash close.
        const c = await tx.charge.create({ data: { leaseId: lease.id, period: "DEPOSIT", kind: "deposit", description: "Security deposit", amount: d.deposit, paid: d.deposit, status: "paid", dueDate: lease.startDate } });
        await tx.allocation.create({ data: { chargeId: c.id, amount: d.deposit, source: "opening" } });
      }
      if (d.owed) {
        // As rent for the month before, so commission and tax apply when it's paid, as for any rent.
        const before = addDays(`${d.start.slice(0, 7)}-01`, -1).slice(0, 7), due = `${before}-${String(d.dueDay).padStart(2, "0")}`, today = kampalaToday();
        await tx.charge.create({ data: { leaseId: lease.id, period: before, kind: "rent", description: "Old rent owed", amount: d.owed, dueDate: dateOnly(due < today ? due : today) } });
      }
      // Their open requests and applications are answered by this; others who applied for the unit are told it's taken.
      await tx.tenantLink.updateMany({ where: { tenantId: tenant.id, status: "pending" }, data: { status: "linked", leaseId: lease.id, landlordId: d.landlordId, decidedAt: new Date() } });
      const others = await tx.application.findMany({ where: { status: "pending", OR: [{ tenantId: tenant.id }, { unitId: d.unitId }] } });
      await tx.application.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: "rejected" } });
      return { tenant, lease, others };
    });
  } catch (e) {
    if (e instanceof Error && e.message === "UNIT_TAKEN") return { error: "Someone else was just put in this unit" };
    if (isUniqueViolation(e)) return { error: "This tenant or email was just added by someone else" };
    console.error("tenant import", row.row, e);
    return { error: "Something went wrong with this row, so it wasn't added. Try it again" };
  }
  const { tenant, lease, others } = made;
  await ensureCharges(lease);
  await audit(me.id, "lease.imported", "lease", lease.id, `${tenant.name} → ${row.where}, ${ugx(d.rent)}/mo from ${d.start}${d.deposit ? `, deposit held ${ugx(d.deposit)}` : ""}${d.owed ? `, old rent owed ${ugx(d.owed)}` : ""}`, db, { reason, signed: true });
  for (const o of others) if (o.tenantId !== tenant.id) await notify(o.tenantId, `${row.where} has been let to another tenant.`, "/listings");
  await notify(tenant.id, `Your lease for ${row.where} is now on CasaVilla: rent ${ugx(d.rent)} a month, charged from ${fmtDate(ymd(lease.startDate))}.`, "/tenant");
  return { leaseId: lease.id, tenantId: tenant.id, invite: tenant.passwordHash === NO_PASSWORD && !!tenant.email };
}

/** The first email to a tenant the office added: how to choose a password and sign in. */
export async function inviteTenant(tenantId: number) {
  const t = await db.user.findUnique({ where: { id: tenantId }, select: { name: true, email: true, passwordHash: true } });
  if (!t?.email || t.passwordHash !== NO_PASSWORD) return false;
  return !!(await queueEmail({
    to: t.email, subject: "Your home is now on CasaVilla",
    html: emailHtml({
      title: "Your home is now on CasaVilla",
      lines: [
        `Hello ${t.name.split(" ")[0]},`,
        "CasaVilla Property Management looks after your home. In the app you can see your rent and receipts, read your lease and report repairs.",
        "To start, press the button below and enter this email address. We'll send you a code, then you choose your password.",
      ],
      button: { label: "Choose your password", href: `${SITE}/forgot` },
      footer: "If you don't rent a home from CasaVilla, you can ignore this email. CasaVilla Property Management · Rubaga Road, Kampala",
    }),
  }));
}
