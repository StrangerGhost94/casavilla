"use client";
import { useEffect, useState } from "react";

/** Whole seconds since `on` became true (or since `from`), 0 before that. */
export function useSeconds(on: boolean, from?: number) {
  const [s, set] = useState(0);
  useEffect(() => {
    if (!on) { set(0); return; }
    const start = from ?? Date.now(), look = () => set(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    look();
    const t = setInterval(look, 1000);
    return () => clearInterval(t);
  }, [on, from]);
  return s;
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * While a Mobile Money prompt is open. Nobody can say how long the person or the network will take, so instead of a made-up
 * percentage: how long it has been, what to do if no prompt came, and that it's safe to leave.
 */
export function PayWait({ since, minutes }: { since: number; minutes: number }) {
  const s = useSeconds(true, since);
  if (!s) return <div className="mt-4 h-24" aria-hidden />;
  return (
    <div className="mt-4 min-h-24 text-sm">
      <div className="text-xs text-stone-500">Waiting for <span className="font-semibold tabular-nums text-stone-700">{clock(s)}</span></div>
      <div aria-live="polite" className="mt-2">
        {s < 25 ? <p className="text-stone-600">The prompt usually takes a few moments to reach your phone.</p> : (
          <div className="rounded-xl bg-gold-50 p-3 text-left text-gold-800">
            <div className="font-semibold">{s < 120 ? "No prompt yet?" : "Still waiting for Mobile Money"}</div>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>Check that the phone with this number is on, has network, and has enough balance.</li>
              <li>Already typed your PIN? Then just wait. Please don&apos;t pay a second time.</li>
              <li>You can leave this page. We keep checking, and an unanswered request closes by itself after {minutes} minutes.</li>
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
