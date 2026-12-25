"use client";
import { useEffect, useRef, useState } from "react";
import { IDLE_MINUTES } from "@/lib/idle-minutes";

const KEY = "cv-active", LIMIT = IDLE_MINUTES * 60_000, WARN = 60_000;
const USES = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/** Signs an office account out when nobody is using it, after a one-minute warning. All open tabs count as one. */
export function IdleWatch() {
  const [left, setLeft] = useState<number | null>(null);
  const stay = useRef(() => {});
  useEffect(() => {
    let mine = Date.now(), told = 0, leaving = false, warned = false;
    const last = () => { try { return Math.max(mine, Math.min(Date.now(), Number(localStorage.getItem(KEY)) || 0)); } catch { return mine; } };
    const leave = async () => {
      if (leaving) return;
      leaving = true;
      await fetch("/api/active", { method: "DELETE", signal: AbortSignal.timeout(4000) }).catch(() => null);
      location.replace(`/login?idle=1&next=${encodeURIComponent(location.pathname + location.search)}`);
    };
    const touched = () => {
      const now = Date.now();
      if (leaving) return;
      // The phone was asleep past the limit: waking it with a tap doesn't count.
      if (now - last() >= LIMIT) return void leave();
      mine = now;
      warned = false;
      setLeft(null);
      if (now - told < 60_000) return;
      told = now;
      try { localStorage.setItem(KEY, String(now)); } catch { /* private window */ }
      void fetch("/api/active", { method: "POST" }).then((r) => { if (r.status === 401) void leave(); }).catch(() => { told = 0; });
    };
    const check = () => {
      if (leaving) return;
      const rest = LIMIT - (Date.now() - last());
      if (rest <= 0) return void leave();
      warned = rest <= WARN;
      setLeft(warned ? Math.ceil(rest / 1000) : null);
    };
    // Keep what other tabs know up to date with the last use here, not only the last report.
    const share = setInterval(() => { try { if (mine > (Number(localStorage.getItem(KEY)) || 0)) localStorage.setItem(KEY, String(mine)); } catch { /* private window */ } }, 5000);
    touched(); // opening the page is using it
    const t = setInterval(check, 1000);
    stay.current = touched;
    // While the warning shows, only answering it counts: closing it on the first touch would let the same tap press what is behind it.
    const seen = (e: Event) => { if (!warned || e.type === "keydown") touched(); };
    USES.forEach((e) => window.addEventListener(e, seen, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(t); clearInterval(share); USES.forEach((e) => window.removeEventListener(e, seen, { capture: true })); document.removeEventListener("visibilitychange", check); };
  }, []);
  if (left === null) return null;
  return (
    <div onClick={() => stay.current()} role="alertdialog" aria-labelledby="idle-title" aria-describedby="idle-text" className="no-print fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-6">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-float">
        <div id="idle-title" className="text-lg font-bold text-brand-950">Still there?</div>
        <p id="idle-text" className="mt-1 text-sm text-stone-600">You&apos;ll be signed out in <b className="tabular-nums">{left}</b> second{left === 1 ? "" : "s"} because the app isn&apos;t being used.</p>
        <button type="button" className="btn-primary mt-4 w-full">Stay signed in</button>
      </div>
    </div>
  );
}
