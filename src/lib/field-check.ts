import { isEmail, isUgPhone, normalizePhone } from "./format";

/** What to say under a box, in plain words. Pure, so it can be tested. */
export type Facts = {
  type: string; value: string; min?: string; max?: string; minLength?: number; maxLength?: number; title?: string; pattern?: string;
  v: Partial<Record<"valueMissing" | "typeMismatch" | "patternMismatch" | "tooShort" | "tooLong" | "rangeUnderflow" | "rangeOverflow" | "stepMismatch" | "badInput" | "customError", boolean>>; custom?: string;
};
const nice = (x?: string) => (x && /^\d+$/.test(x) ? Number(x).toLocaleString("en-US") : x ?? "");
const day = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? new Date(`${x}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : x ?? "");

export function explain(f: Facts): string {
  const { v } = f;
  if (v.customError) return f.custom || "Please check this.";
  if (v.badInput) return f.type === "date" ? "That date isn't complete." : "Use numbers only.";
  if (v.valueMissing) {
    if (f.type === "checkbox") return "Tick this box to continue.";
    if (f.type === "radio" || f.type.startsWith("select")) return "Please choose one.";
    if (f.type === "file") return "Please add a file.";
    if (f.type === "date") return "Please choose a date.";
    return "Please fill this in.";
  }
  if (v.typeMismatch) return f.type === "email" ? "That email doesn't look complete. Example: name@gmail.com" : "That link doesn't look right. Example: https://youtu.be/…";
  if (v.tooShort) return `At least ${f.minLength} characters. You have ${f.value.length}.`;
  if (v.tooLong) return `At most ${f.maxLength} characters. You have ${f.value.length}.`;
  if (v.rangeUnderflow) return f.type === "date" ? `Choose ${day(f.min)} or later.` : `The lowest you can enter is ${nice(f.min)}.`;
  if (v.rangeOverflow) return f.type === "date" ? `Choose ${day(f.max)} or earlier.` : `The highest you can enter is ${nice(f.max)}.`;
  if (v.stepMismatch) return "Use a whole number here.";
  if (v.patternMismatch) return f.pattern === "\\d{6}" ? "The code is 6 numbers." : f.title || "That doesn't look right. Please check it.";
  return "Please check this.";
}

/** A phone box: what it should show once they move on, and what's wrong with it, if anything. */
export function phoneCheck(raw: string): { show: string; problem: string } {
  const s = raw.trim();
  if (!s) return { show: "", problem: "" };
  if (/[a-z@]/i.test(s)) return { show: s, problem: "Use numbers only, e.g. 0772 123 456." };
  const p = normalizePhone(s);
  if (isUgPhone(p)) { const l = `0${p.slice(4)}`; return { show: `${l.slice(0, 4)} ${l.slice(4, 7)} ${l.slice(7)}`, problem: "" }; }
  if (/^(\+|00)/.test(s) && !p.startsWith("+256") && /^\+\d{9,15}$/.test(p)) return { show: s, problem: "" };
  const n = s.replace(/\D/g, "").length, want = s.replace(/\D/g, "").startsWith("256") ? 12 : 10;
  return { show: s, problem: n < want ? `Too short: phone numbers have ${want} digits and this has ${n}.` : n > want ? `Too long: phone numbers have ${want} digits and this has ${n}.` : "That phone number doesn't look right. Example: 0772 123 456." };
}

const SLIPS: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gmail.cm": "gmail.com", "gmil.com": "gmail.com", "gnail.com": "gmail.com", "gamil.com": "gmail.com", "gmaill.com": "gmail.com",
  "yaho.com": "yahoo.com", "yahoo.con": "yahoo.com", "yahoo.co": "yahoo.com", "yhoo.com": "yahoo.com", "hotmial.com": "hotmail.com", "hotmail.con": "hotmail.com", "outlok.com": "outlook.com", "outlook.con": "outlook.com", "iclod.com": "icloud.com", "icloud.con": "icloud.com",
};
/** "jane@gmial.com" → "jane@gmail.com"; null when the address looks fine. */
export function emailSlip(raw: string): string | null {
  const s = raw.trim(), at = s.lastIndexOf("@"), fix = SLIPS[s.slice(at + 1).toLowerCase()];
  return isEmail(s) && fix ? `${s.slice(0, at)}@${fix}` : null;
}
