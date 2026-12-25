"use client";
import { useEffect } from "react";
import { groupTyped, group, readAmount } from "@/lib/amount";
import { emailSlip, explain, phoneCheck } from "@/lib/field-check";

/**
 * Helps with every form in the app, from one place:
 *  - says what's wrong under the box, once the person has moved on from it (never while they first type), and takes the
 *    message away the moment it's right;
 *  - on Save, marks every box that needs attention, opens any fold hiding one, and goes to the first;
 *  - tidies what was typed: commas in amounts, "500k" and "1.5m", phone numbers, links without https://, pasted codes.
 * The server still checks everything. If this never loads, forms work as plain browser forms.
 */
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const isField = (t: EventTarget | null): t is Field => t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
// Only touch pages React has finished waking up: an extra element before that would make it redraw the page.
const awake = (el: Element) => Object.keys(el).some((k) => k.startsWith("__reactProps$"));
const isAmount = (el: Field) => el instanceof HTMLInputElement && el.dataset.amount !== undefined;
const isPhone = (el: Field) => el instanceof HTMLInputElement && el.inputMode === "tel";

const setter = typeof window === "undefined" ? undefined : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
const put = (el: HTMLInputElement, v: string) => setter?.call(el, v);
/** Changes a box as if the person had typed it, so React sees it too. */
const type = (el: HTMLInputElement, v: string) => { if (el.value !== v) { put(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); } };

/** Rules the browser doesn't know. Only for boxes this file looks after; others keep their own. */
function rules(el: Field) {
  if (!(el instanceof HTMLInputElement)) return;
  const other = (name: string) => (el.form?.elements.namedItem(name) as HTMLInputElement | null)?.value;
  if (isAmount(el)) {
    const n = readAmount(el.value), min = Number(el.dataset.min ?? 0), max = Number(el.dataset.max ?? Infinity);
    el.setCustomValidity(!el.value.trim() ? "" : n === null || !Number.isInteger(n) ? "Write an amount, like 500,000 or 500k."
      : n < min ? `The lowest you can enter is ${group(min)}.` : n > max ? `The highest you can enter is ${group(max)}.` : "");
  } else if (isPhone(el)) el.setCustomValidity(phoneCheck(el.value).problem);
  else if (el.type === "password" && el.name === "confirm" && other("next") !== undefined) el.setCustomValidity(el.value && el.value !== other("next") ? "The two passwords aren't the same yet." : "");
  else if (el.type === "date" && el.name === "endDate" && other("startDate")) el.setCustomValidity(el.value && el.value <= other("startDate")! ? "The end must be after the start." : "");
}

/** What the box should hold once they've finished with it. */
function tidy(el: Field) {
  if (!(el instanceof HTMLInputElement) || el.readOnly || el.disabled || !el.value) return;
  if (isAmount(el)) { const n = readAmount(el.value); if (n !== null && Number.isInteger(n)) type(el, group(n)); }
  else if (isPhone(el)) type(el, phoneCheck(el.value).show);
  else if (el.type === "url") { const v = el.value.trim(); if (v && !/^[a-z]+:/i.test(v) && /^[^\s/]+\.[^\s]+$/.test(v)) type(el, `https://${v}`); }
}

const shown = new Map<Field, HTMLElement>();
let n = 0;

/** Under the box itself, not beside it: climbs out of rows and of the little wrapper that holds an icon. */
function place(el: Field): Element {
  let at: Element = (el.type === "checkbox" || el.type === "radio") ? el.closest("label") ?? el : el;
  for (let i = 0; i < 4; i++) {
    const p = at.parentElement;
    if (!p || p === el.form || p.tagName === "FIELDSET") break;
    const s = getComputedStyle(p);
    const row = (s.display.endsWith("flex") && !s.flexDirection.startsWith("column")) || s.display.endsWith("grid");
    const wrap = s.position === "relative" && Math.abs(p.offsetHeight - (at as HTMLElement).offsetHeight) < 4;
    if (at.tagName === "LABEL" && !row) break;
    if (!row && !wrap) break;
    at = p;
  }
  return at;
}

function hide(el: Field) {
  const m = shown.get(el);
  if (!m) return;
  shown.delete(el); m.remove();
  el.removeAttribute("aria-invalid");
  if (el.getAttribute("aria-describedby") === m.id) el.removeAttribute("aria-describedby");
}

function show(el: Field, text: string, loud: boolean, fix?: string) {
  let m = shown.get(el);
  if (m && m.dataset.text === text) return;
  hide(el);
  m = document.createElement("span");
  m.id = `cv-help-${++n}`; m.dataset.text = text;
  m.className = fix ? "field-msg field-tip" : "field-msg";
  if (loud) m.setAttribute("role", "alert");
  m.append(text);
  if (fix && el instanceof HTMLInputElement) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = fix; b.className = "ml-1 font-semibold underline underline-offset-2";
    b.onclick = () => { hide(el); type(el, fix); };
    m.append(b, "?");
  } else el.setAttribute("aria-invalid", "true");
  if (!el.hasAttribute("aria-describedby")) el.setAttribute("aria-describedby", m.id);
  place(el).after(m);
  shown.set(el, m);
}

const problem = (el: Field) => {
  rules(el);
  if (!el.willValidate || el.validity.valid) return "";
  const i = el as HTMLInputElement;
  return explain({ type: el.type, value: el.value, min: i.min, max: i.max, minLength: i.minLength, maxLength: i.maxLength, title: el.title, pattern: i.pattern, v: el.validity, custom: el.validationMessage });
};

export function FormHelp() {
  useEffect(() => {
    let down = false, sweeping: ReturnType<typeof setInterval> | undefined, batch: Field[] = [];
    const left = new Set<Field>();
    const typed = new WeakMap<HTMLInputElement, string>();

    // Some boxes are changed by the page rather than by typing (the place picker), so look again while a message shows.
    const sweep = () => {
      for (const [el, m] of shown) {
        if (!el.isConnected || !m.isConnected) { hide(el); continue; }
        if (m.classList.contains("field-tip")) continue;
        const p = problem(el);
        if (!p) hide(el);
      }
      if (!shown.size) { clearInterval(sweeping); sweeping = undefined; }
    };
    const watch = () => { if (shown.size) sweeping ??= setInterval(sweep, 400); };

    const settle = () => {
      for (const el of left) {
        if (!el.isConnected || el === document.activeElement || !awake(el)) continue;
        const p = el.value ? problem(el) : "";
        if (p) show(el, p, true);
        else if (el.value) {
          const slip = el.type === "email" ? emailSlip(el.value) : null;
          if (slip) show(el, "Did you mean", true, slip); else hide(el);
        }
      }
      left.clear(); watch();
    };
    const out = (e: FocusEvent) => {
      const el = e.target;
      if (!isField(el) || !el.form || ["checkbox", "radio", "file", "hidden", "submit"].includes(el.type)) return;
      tidy(el); left.add(el);
      // A message pushes the page down. Never do that between pressing a button and letting go, or the tap misses it.
      if (!down) setTimeout(settle, 0);
    };
    const press = () => { down = true; };
    const lift = () => { down = false; setTimeout(settle, 60); };

    const input = (e: Event) => {
      const el = e.target;
      if (!isField(el)) return;
      if (el instanceof HTMLInputElement && isAmount(el) && !(e as InputEvent).isComposing) {
        const was = typed.get(el) ?? "", kind = (e as InputEvent).inputType;
        let v = el.value, caret = el.selectionStart ?? v.length;
        // Deleting just a comma takes the number before it too, or the box would put the comma straight back.
        if (kind === "deleteContentBackward" && was.length === v.length + 1 && was[caret] === ",") { v = v.slice(0, Math.max(0, caret - 1)) + v.slice(caret); caret = Math.max(0, caret - 1); }
        const g = groupTyped(v);
        if (g !== el.value) {
          const digits = v.slice(0, caret).replace(/\D/g, "").length;
          put(el, g);
          let at = 0;
          for (let d = 0; at < g.length && d < digits; at++) if (/\d/.test(g[at])) d++;
          if (el === document.activeElement) el.setSelectionRange(at, at);
        }
        typed.set(el, el.value);
      }
      const m = shown.get(el);
      if (m && (m.classList.contains("field-tip") || !problem(el))) hide(el);
    };

    // Pressing Save on an iPhone doesn't leave the box first, and saved details arrive without typing: tidy them all here.
    const click = (e: MouseEvent) => {
      const b = (e.target as Element | null)?.closest?.("button,input[type=submit]") as HTMLButtonElement | null;
      if (!b || !b.form || b.type !== "submit" || b.formNoValidate) return;
      for (const el of Array.from(b.form.elements)) if (isField(el)) { tidy(el); rules(el); }
    };

    const flush = () => {
      const all = batch.filter((el) => el.isConnected); batch = [];
      for (const el of all) {
        const p = problem(el);
        if (p) show(el, p, false);
        for (let d = el.parentElement?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
      }
      watch();
      const first = all.find((el) => shown.has(el) && (el.offsetParent || shown.get(el)!.offsetParent));
      if (!first) return;
      if (first.offsetWidth > 2) first.focus({ preventScroll: true });
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      (first.offsetWidth > 2 ? first : shown.get(first)!).scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    };
    const invalid = (e: Event) => {
      const el = e.target;
      if (!isField(el) || !el.form || !awake(el)) return; // the browser's own message
      e.preventDefault();
      if (!batch.length) setTimeout(flush, 0);
      if (!batch.includes(el)) batch.push(el);
    };
    const reset = (e: Event) => { for (const el of [...shown.keys()]) if (el.form === e.target) hide(el); };

    // A code copied as "123 456" (or with a dash) still fits its six places.
    const paste = (e: ClipboardEvent) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || el.pattern !== "\\d{6}") return;
      const code = (e.clipboardData?.getData("text") ?? "").replace(/\D/g, "");
      if (code.length === 6) { e.preventDefault(); type(el, code); }
    };

    const on: [string, (e: never) => void][] = [["focusout", out], ["pointerdown", press], ["pointerup", lift], ["pointercancel", lift], ["input", input], ["change", input], ["click", click], ["invalid", invalid], ["reset", reset], ["paste", paste]];
    for (const [k, f] of on) document.addEventListener(k, f as EventListener, true);
    return () => { for (const [k, f] of on) document.removeEventListener(k, f as EventListener, true); clearInterval(sweeping); };
  }, []);
  return null;
}
