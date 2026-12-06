"use client";
import { useId, useSyncExternalStore } from "react";
import { Moon, Smartphone, Sun } from "lucide-react";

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
  { value: "auto", label: "Auto", Icon: Smartphone },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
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

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700" aria-hidden><Moon className="h-[18px] w-[18px]" /></span>
      <span className="min-w-[10rem] flex-1">
        <span id={`${name}-label`} className="block text-sm font-medium text-stone-800">Appearance</span>
        <span id={`${name}-hint`} className="block text-xs text-stone-500" aria-live="polite">
          {theme === null ? " " : theme === "auto" ? `Follows your phone · ${dark ? "dark" : "light"} now` : `Always ${theme}`}
        </span>
      </span>
      <div role="radiogroup" aria-labelledby={`${name}-label`} aria-describedby={`${name}-hint`} className="ml-12 flex rounded-xl border border-stone-200 bg-stone-50 p-0.5 sm:ml-0">
        {OPTIONS.map(({ value, label, Icon }) => (
          <label key={value}
            className="relative flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:text-brand-900 has-[:checked]:bg-brand-800 has-[:checked]:text-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold-400 has-[:focus-visible]:ring-offset-1">
            <input type="radio" name={name} value={value} checked={theme === value} onChange={() => choose(value)} className="sr-only" />
            <Icon className="h-3.5 w-3.5" aria-hidden />{label}
          </label>
        ))}
      </div>
    </div>
  );
}
