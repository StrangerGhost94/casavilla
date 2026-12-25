"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { backFrom, publicParent, step, type Stop } from "@/lib/trail";

// Kept per tab and only as page addresses. Without storage (private mode), Back uses the page's own parent.
const KEY = "cv-trail";
const read = (): Stop[] => { try { const t = JSON.parse(sessionStorage.getItem(KEY) || "[]"); return Array.isArray(t) ? t : []; } catch { return []; } };
const write = (t: Stop[]) => { try { sessionStorage.setItem(KEY, JSON.stringify(t)); } catch {} };

let poppedTo = "";
function record() {
  const t = step(read(), location.pathname + location.search, poppedTo === location.href);
  poppedTo = "";
  write(t);
  return t;
}

/** Notes each page as it opens. Once, in the root layout. */
export function Trail() {
  const path = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type === "back_forward") poppedTo = location.href;
    const pop = () => { poppedTo = location.href; };
    const show = (e: PageTransitionEvent) => { if (e.persisted) { pop(); record(); } };
    // Capture: before Next.js handles it and the page changes.
    window.addEventListener("popstate", pop, true);
    window.addEventListener("pageshow", show);
    return () => { window.removeEventListener("popstate", pop, true); window.removeEventListener("pageshow", show); };
  }, []);
  // A new page starts at the top. Next.js leaves it partway down when some of it is already in view, which happens
  // after a long form. Back and forward keep the place they left; so do reloads and links to a part of a page.
  const shown = useRef(path);
  useEffect(() => {
    if (shown.current !== path && poppedTo !== location.href && !location.hash) window.scrollTo({ top: 0, behavior: "instant" });
    shown.current = path;
    record();
  }, [path, search]);
  return null;
}

/** Goes back to where they came from; `fallback` when they arrived from outside. */
export function useGoBack() {
  const router = useRouter();
  return useCallback((fallback: string) => {
    const to = backFrom(record());
    if (to?.direct) return router.back();
    if (to) return router.push(to.url);
    write([]); // so the page above doesn't point back down here
    router.push(new URLSearchParams(location.search).has("open") ? location.pathname : fallback);
  }, [router]);
}

/** A back link for pages without the header arrow. Its address is `href`, the page above, for when there's no way back. */
export function BackLink({ href, children, ...rest }: { href: string; children: React.ReactNode; className?: string; "aria-label"?: string }) {
  const goBack = useGoBack();
  return (
    <Link href={href} {...rest} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      goBack(href);
    }}>{children}</Link>
  );
}

/**
 * A settings row that opens in place. Open is part of the address (?open=…), so the back arrow and the phone's own
 * Back close it first instead of leaving the page.
 */
export function SettingRow({ id, icon, iconClass = "bg-brand-50 text-brand-700", title, titleId, detail, children }: {
  id: string; icon: React.ReactNode; iconClass?: string; title: string; titleId?: string; detail?: React.ReactNode; children: React.ReactNode;
}) {
  const current = useSearchParams().get("open");
  const open = current === id;
  const toggle = () => {
    if (open && backFrom(record())?.direct) return window.history.back();
    const u = new URL(location.href);
    if (open) u.searchParams.delete("open"); else u.searchParams.set("open", id);
    // Swapping or closing replaces the entry, so Back never replays each section that was opened.
    window.history[current ? "replaceState" : "pushState"](null, "", u.pathname + u.search);
  };
  return (
    <details className="group" open={open}>
      <summary onClick={(e) => { e.preventDefault(); toggle(); }} className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition hover:bg-stone-50">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconClass}`} aria-hidden>{icon}</span>
        <span className="min-w-0 flex-1">
          <span id={titleId} className="block truncate text-sm font-medium text-stone-800">{title}</span>
          {detail && <span className="block truncate text-xs text-stone-500" aria-live="polite">{detail}</span>}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-stone-400 transition group-open:rotate-90" aria-hidden />
      </summary>
      {children}
    </details>
  );
}

/** The arrow beside the logo on phones: an installed app has no browser button. Listings have their own, on the photo. */
export function HeaderBack() {
  const path = usePathname();
  const goBack = useGoBack();
  if (path === "/" || /^\/(listings|stays|sale|build\/plans)\/./.test(path)) return null;
  return (
    <button type="button" aria-label="Back" onClick={() => goBack(publicParent(path))} className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-white/10 md:hidden">
      <ArrowLeft className="h-5 w-5" />
    </button>
  );
}
