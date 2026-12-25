"use client";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

type Pic = { src: string; alt: string };
const Album = createContext<Pic[] | null>(null);

/** Photos that belong together: opening one lets people swipe to the rest. Each PhotoZoom inside says which it is (`index`). */
export function PhotoAlbum({ photos, children }: { photos: Pic[]; children: React.ReactNode }) {
  return <Album.Provider value={photos}>{children}</Album.Provider>;
}

/** Tap-to-enlarge photo that stays inside the app (instead of opening the raw image with no way back). */
export function PhotoZoom({ src, alt, index, className, children }: { src: string; alt: string; index?: number; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const album = useContext(Album);
  const inAlbum = album && index !== undefined;
  // The open photo is a step of its own, so the phone's Back closes it instead of leaving the page.
  useEffect(() => {
    if (!open) return;
    const back = () => setOpen(false);
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [open]);
  const show = () => { window.history.pushState(null, ""); setOpen(true); };
  const hide = () => { setOpen(false); window.history.back(); };
  return (
    <>
      <button type="button" onClick={show} className={className} aria-label={`View ${alt}`}>{children}</button>
      {/* On the page itself, not in place: a parent that moves (pull to refresh) would carry a fixed layer with it. */}
      {open && createPortal(<Viewer photos={inAlbum ? album : [{ src, alt }]} start={inAlbum ? index : 0} close={hide} />, document.body)}
    </>
  );
}

function Viewer({ photos, start, close }: { photos: Pic[]; start: number; close: () => void }) {
  const [at, setAt] = useState(start);
  const strip = useRef<HTMLDivElement>(null);
  const x = useRef<HTMLButtonElement>(null);
  const now = useRef(start);
  const onClose = useRef(close);
  useEffect(() => { onClose.current = close; });
  const many = photos.length > 1;

  const go = (i: number) => {
    const el = strip.current;
    if (!el || i < 0 || i >= photos.length) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: i * el.clientWidth, behavior: calm ? "instant" : "smooth" });
  };

  useLayoutEffect(() => {
    const el = strip.current!;
    // Opens on the photo that was tapped, and stays on the same one when the phone is turned.
    const line = () => el.scrollTo({ left: now.current * el.clientWidth, behavior: "instant" });
    line();
    const ro = new ResizeObserver(line);
    ro.observe(el);
    const before = document.activeElement as HTMLElement | null;
    x.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { ro.disconnect(); document.body.style.overflow = overflow; before?.focus?.({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose.current();
      const el = strip.current;
      if (!el || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
      e.preventDefault();
      const to = now.current + (e.key === "ArrowRight" ? 1 : -1);
      if (to >= 0 && to < el.children.length) el.scrollTo({ left: to * el.clientWidth, behavior: "instant" });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const arrow = "absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white ring-1 ring-white/25";
  return (
    <div role="dialog" aria-modal="true" aria-label="Photos" onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[80] flex flex-col bg-black/95 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
        <span className="min-w-0 flex-1 truncate text-sm">{photos[at].alt}</span>
        {many && <span className="shrink-0 text-sm font-semibold tabular-nums" aria-live="polite">{at + 1} / {photos.length}</span>}
        <button ref={x} type="button" onClick={close} aria-label="Close" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15"><X className="h-5 w-5" /></button>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={strip} className="flex h-full snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none]"
          onScroll={(e) => {
            const el = e.currentTarget;
            const i = Math.min(photos.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
            if (i !== now.current) { now.current = i; setAt(i); }
          }}>
          {photos.map((p, i) => (
            // Tapping the dark space around a photo closes it, as before.
            <div key={i} onClick={(e) => { if (e.target === e.currentTarget) close(); }} className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center">
              {/* Only this photo and its neighbours, to save data. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {Math.abs(i - at) <= 1 && <img src={p.src} alt={p.alt} className="max-h-full max-w-full object-contain" />}
            </div>
          ))}
        </div>
        {many && at > 0 && <button type="button" aria-label="Previous photo" onClick={() => go(at - 1)} className={`${arrow} left-3`}><ChevronLeft className="h-6 w-6" /></button>}
        {many && at < photos.length - 1 && <button type="button" aria-label="Next photo" onClick={() => go(at + 1)} className={`${arrow} right-3`}><ChevronRight className="h-6 w-6" /></button>}
      </div>
    </div>
  );
}
