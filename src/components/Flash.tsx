"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, X } from "lucide-react";

/** Shows ?error=… from a refused action, or ?done=… from one that worked, as a banner at the top of the screen, then tidies the URL. */
export function Flash() {
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const error = params.get("error");
  const done = params.get("done");
  const [shown, setShown] = useState<{ text: string; good: boolean } | null>(null);
  // Its own timer: tidying the URL re-runs the effect below, which would otherwise cancel it.
  useEffect(() => { if (!shown) return; const t = setTimeout(() => setShown(null), 7000); return () => clearTimeout(t); }, [shown]);

  useEffect(() => {
    // Only the app's own short messages: /delete-account?done=1 and the like are read by those pages themselves.
    const good = !error && !!done && done.length > 3;
    if (!error && !good) return;
    setShown({ text: (error ?? done)!.slice(0, 200), good });
    if (error) window.dispatchEvent(new Event("cv-error")); // cancels any "Saved" tick on submit buttons
    const rest = new URLSearchParams(params.toString()); rest.delete("error"); if (good) rest.delete("done");
    router.replace(path + (rest.size ? `?${rest}` : ""), { scroll: false });
  }, [error, done, params, path, router]);

  // From a tap that showed its result at once and then didn't go through (components/Optimistic.tsx).
  useEffect(() => {
    const on = (e: Event) => setShown({ text: (e as CustomEvent<string>).detail, good: false });
    window.addEventListener("cv-toast", on);
    return () => window.removeEventListener("cv-toast", on);
  }, []);

  if (!shown) return null;
  return (
    <div role={shown.good ? "status" : "alert"} className="fixed inset-x-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-[70] mx-auto max-w-md animate-fade-up">
      <div className={`flex items-start gap-3 rounded-2xl border bg-white p-3.5 text-sm text-stone-800 shadow-float ${shown.good ? "border-brand-100" : "border-maroon-100"}`}>
        {shown.good ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" /> : <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-maroon-500" />}
        <div className="flex-1">{shown.text}</div>
        <button type="button" onClick={() => setShown(null)} aria-label="Dismiss" className="-m-1 rounded-full p-1 text-stone-400 hover:text-stone-700"><X className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
