"use client";
import { useId, useSyncExternalStore } from "react";
import { Check, ChevronRight, Moon, Smartphone, Sun } from "lucide-react";

/**
 * Profile → Appearance: Automatic (follows the phone), Light or Dark. Saved on this device; layout.tsx applies it
 * before the page draws, so there's never a flash of the wrong theme.
 *  - Real radio buttons: arrow keys move between choices and screen readers announce "1 of 3, selected".
 *  - Shows nothing selected until it knows the saved choice (never a wrong highlight while loading).
 *  - Switching is instant: transitions are paused for that frame so colours don't animate halfway.
 *  - Other open tabs follow the change; "Automatic" says what the phone is using right now.
 */
type Theme = "auto" | "light" | "dark";
const KEY = "cv-theme";
const OPTIONS = [
  { value: "auto", label: "Automatic", hint: "Matches your phone's setting", Icon: Smartphone },
  { value: "light", label: "Light", hint: "Always light", Icon: Sun },
  { value: "dark", label: "Dark", hint: "Always dark, easier at night", Icon: Moon },
] as const;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
function subscribe(l: () => void) {
  listeners.add(l);
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  // Another tab changed it: apply here too.
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { apply(read()); notify(); } };
  mq.addEventListener("change", l);
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(l); mq.removeEventListener("change", l); window.removeEventListener("storage", onStorage); };
}
function read(): Theme {
  try { const t = localStorage.getItem(KEY); return t === "light" || t === "dark" ? t : "auto"; } catch { return "auto"; }
}
const phoneIsDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

/** Applies a theme at once, without every hover colour animating to the new one. */
function apply(t: Theme) {
  const still = document.createElement("style");
  still.textContent = "*,*::before,*::after{transition:none!important}";
  document.head.appendChild(still);
  if (t === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  void getComputedStyle(document.body).color; // let the new colours land first
  requestAnimationFrame(() => still.remove());
}

export function ThemeChoice() {
  const name = useId();
  // null on the server and during the first paint: nothing is shown as chosen until the saved choice is known.
  const theme = useSyncExternalStore(subscribe, read, () => null);
  const dark = useSyncExternalStore(subscribe, phoneIsDark, () => false);

  const choose = (t: Theme) => {
    try { if (t === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch {}
    apply(t);
    notify();
  };

  const now = theme === null ? "\u00a0" : theme === "auto" ? `Automatic · ${dark ? "dark" : "light"} now` : theme === "light" ? "Light" : "Dark";
  return (
    // Same row as the other settings: what it's set to underneath, the arrow, and the choices when tapped.
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition hover:bg-stone-50">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700" aria-hidden><Moon className="h-[18px] w-[18px]" /></span>
        <span className="min-w-0 flex-1">
          <span id={`${name}-label`} className="block truncate text-sm font-medium text-stone-800">Appearance</span>
          <span className="block truncate text-xs text-stone-500" aria-live="polite">{now}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-stone-400 transition group-open:rotate-90" aria-hidden />
      </summary>
      <div role="radiogroup" aria-labelledby={`${name}-label`} className="divide-y divide-stone-100 border-t border-stone-100">
        {OPTIONS.map(({ value, label, hint, Icon }) => (
          <label key={value} className="flex cursor-pointer items-center gap-3 py-3 pl-[4.25rem] pr-4 transition hover:bg-stone-50 has-[:focus-visible]:bg-brand-50">
            <input type="radio" name={name} value={value} checked={theme === value} onChange={() => choose(value)} className="sr-only" />
            <Icon className="h-[18px] w-[18px] shrink-0 text-stone-500" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-stone-800">{label}</span>
              <span className="block text-xs text-stone-500">{value === "auto" ? `${hint} (${dark ? "dark" : "light"} now)` : hint}</span>
            </span>
            {theme === value && <Check className="h-5 w-5 shrink-0 text-brand-700" aria-hidden />}
          </label>
        ))}
      </div>
    </details>
  );
}
