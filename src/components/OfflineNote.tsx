"use client";
import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

/**
 * When the offline helper (public/sw.js) shows a saved copy of a page, it says so in a Server-Timing entry
 * ("cv-offline", with the time it was saved). This shows the offline banner, holds back forms that need a
 * connection (except ones marked data-offline-ok, like the repair report), and reloads once the connection is back.
 */
export function OfflineNote() {
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const entry = nav?.serverTiming?.find((s) => s.name === "cv-offline");
    if (!entry) return;
    setSavedAt(Number(entry.description) || 0);

    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLElement | null;
      if (form?.closest("[data-offline-ok]")) return;
      e.preventDefault();
      e.stopPropagation();
      setBlocked(true);
      setTimeout(() => setBlocked(false), 3500);
    };
    // Back online: show the live page again, but only once CasaVilla actually answers (the browser's "online"
    // signal also fires on a network change that still has no internet, and reloading then would lose the page).
    let gone = false;
    const check = () => {
      fetch("/manifest.webmanifest", { cache: "no-store" }).then((r) => { if (r.ok && !gone) location.reload(); }).catch(() => {});
    };
    const leaving = () => { gone = true; };
    const ping = setInterval(check, 10000);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("online", check);
    window.addEventListener("pagehide", leaving);
    return () => {
      document.removeEventListener("submit", onSubmit, true); window.removeEventListener("online", check);
      window.removeEventListener("pagehide", leaving); clearInterval(ping);
    };
  }, []);

  if (savedAt === null) return null;
  const when = savedAt ? new Date(savedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null;
  return (
    <>
      <div role="status" className="no-print fixed inset-x-3 top-[calc(env(safe-area-inset-top)+10px)] z-[9999] flex items-start gap-2 rounded-xl bg-gold-700 px-3 py-2.5 text-xs font-semibold leading-snug text-white shadow-float lg:inset-x-auto lg:left-1/2 lg:w-[28rem] lg:-translate-x-1/2">
        <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{when ? `You're offline — this is your saved copy from ${when}. Paying and other changes need a connection.` : "You're offline — showing what you last saw. It will refresh when you're back online."}</span>
      </div>
      {blocked && (
        <div role="alert" className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[9999] rounded-xl bg-maroon-700 px-4 py-3 text-sm font-medium text-white shadow-float lg:inset-x-auto lg:left-1/2 lg:w-[28rem] lg:-translate-x-1/2">
          You&apos;re offline — this needs a connection. Try again when you&apos;re back online.
        </div>
      )}
    </>
  );
}
