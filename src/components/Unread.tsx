"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell, X } from "lucide-react";

type Unread = { count: number; latest: { id: number; message: string } | null };
const NEWS = "cv-unread";
const EVERY = 60_000;

/** The red number on the bell. Starts from what the page was drawn with and follows the watcher below. */
export function UnreadCount({ initial }: { initial: number }) {
  const [n, setN] = useState(initial);
  useEffect(() => setN(initial), [initial]);
  useEffect(() => {
    const on = (e: Event) => setN((e as CustomEvent<number>).detail);
    window.addEventListener(NEWS, on);
    return () => window.removeEventListener(NEWS, on);
  }, []);
  if (n <= 0) return null;
  return <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-maroon-500 px-1 text-[9px] font-bold text-white ring-2 ring-brand-900">{n > 99 ? "99+" : n}</span>;
}

/**
 * Something new pops up at the top of the app, like a chat message: when it arrives while the app is open, and once
 * when the app is opened with something unread. Also puts the number on the app's icon. Each one pops up only once.
 */
export function UnreadWatch({ userId }: { userId: number }) {
  const path = usePathname();
  const [show, setShow] = useState<Unread | null>(null);

  useEffect(() => {
    const key = `cv-note-shown:${userId}`;
    let gone = false, at = 0;
    const check = async () => {
      if (document.hidden) return;
      at = Date.now();
      const r = await fetch("/api/unread", { cache: "no-store" }).catch(() => null);
      if (!r?.ok || gone) return;
      const u = (await r.json()) as Unread;
      window.dispatchEvent(new CustomEvent(NEWS, { detail: u.count }));
      const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
      void (u.count ? nav.setAppBadge?.(u.count) : nav.clearAppBadge?.())?.catch(() => {});
      if (!u.latest) return setShow(null);
      let seen = 0;
      try { seen = Number(localStorage.getItem(key)) || 0; localStorage.setItem(key, String(Math.max(seen, u.latest.id))); } catch { /* private window */ }
      if (u.latest.id > seen && !location.pathname.startsWith("/notifications")) setShow(u);
    };
    const back = () => { if (Date.now() - at > 5000) void check(); };
    const pushed = (e: MessageEvent) => { if (e.data?.type === "cv-new-note") void check(); };
    const first = setTimeout(check, 1200), t = setInterval(check, EVERY);
    document.addEventListener("visibilitychange", back);
    navigator.serviceWorker?.addEventListener("message", pushed);
    return () => { gone = true; clearTimeout(first); clearInterval(t); document.removeEventListener("visibilitychange", back); navigator.serviceWorker?.removeEventListener("message", pushed); };
  }, [userId]);

  useEffect(() => { setShow(null); }, [path]);
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(null), 12_000);
    return () => clearTimeout(t);
  }, [show]);

  return (
    <div role="status" className="no-print pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] lg:justify-end lg:px-8">
      {show?.latest && (
        <div className="pointer-events-auto flex w-full max-w-sm items-start gap-1 rounded-2xl border border-stone-200 bg-white p-2 text-stone-800 shadow-float">
          {/* A plain link: the route marks it read, so it must not be prefetched. */}
          <a href={`/notifications/${show.latest.id}`} className="flex min-w-0 flex-1 items-start gap-3 rounded-xl p-1.5">
            <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white"><Bell className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-brand-700">{show.count > 1 ? `${show.count} unread` : "New"}</span>
              <span className="line-clamp-3 break-words text-sm font-medium">{show.latest.message}</span>
            </span>
          </a>
          <button type="button" onClick={() => setShow(null)} aria-label="Close" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100"><X className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}
