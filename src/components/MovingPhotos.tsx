"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { fileSrcSet, fileUrl } from "@/lib/file-url";

const KEY = "cv-photos-still";
/** Someone pressed pause on a photo before: photos stay still for them everywhere on this device. */
const paused = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
/** People who ask their phone for less movement or less data don't get moving photos. */
const wanted = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
const covered = () => document.hidden || !!document.querySelector('[aria-modal="true"]');

// ---------------------------------------------------------------- cards in a list
// The cards on screen take turns, one move at a time, so a page full of homes stays calm to look at.
const onScreen = new Set<{ next: () => void }>();
let timer: ReturnType<typeof setInterval> | undefined;
const TURN = 2200;
function tick() {
  if (covered() || paused()) return;
  const card = onScreen.values().next().value;
  if (!card) return;
  onScreen.delete(card); onScreen.add(card); // to the back of the queue
  card.next();
}
function join(card: { next: () => void }) { onScreen.add(card); timer ??= setInterval(tick, TURN); }
function leave(card: { next: () => void }) { onScreen.delete(card); if (!onScreen.size) { clearInterval(timer); timer = undefined; } }

/** A card's photos. The cover is there from the start; each next one is fetched only when it's about to show. */
export function CardPhotos({ ids, sizes, children }: { ids: number[]; sizes: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [glide, setGlide] = useState(true);
  const [loaded, setLoaded] = useState(0); // photos after the cover that have been asked for
  const ready = useRef(new Set<number>());
  const pos = useRef(0), turns = useRef(0);

  useEffect(() => {
    if (ids.length < 2 || !wanted()) return;
    const move = (to: number) => { pos.current = to; setGlide(true); setAt(to); };
    const card = {
      next() {
        // Twice round, then it rests on the cover until it's scrolled back to.
        if (turns.current >= 2 || pos.current >= ids.length) return;
        const to = pos.current + 1;
        if (to < ids.length && !ready.current.has(to)) { setLoaded((n) => Math.max(n, to)); return; } // shows on its next turn
        move(to);
      },
    };
    const io = new IntersectionObserver(([e]) => {
      if (e.intersectionRatio >= 0.7) { setLoaded((n) => Math.max(n, 1)); join(card); } else { leave(card); if (!e.isIntersecting) turns.current = 0; }
    }, { threshold: [0, 0.7] });
    io.observe(box.current!);
    return () => { io.disconnect(); leave(card); };
  }, [ids.length]);

  // After the last photo comes a copy of the cover; landing on it, jump back to the real one unseen.
  const landed = () => { if (pos.current === ids.length) { pos.current = 0; turns.current++; setGlide(false); setAt(0); } };
  return (
    <div ref={box} className="absolute inset-0 overflow-hidden">
      <div data-at={at} onTransitionEnd={(e) => e.target === e.currentTarget && landed()}
        className={`flex h-full w-full ${glide ? "transition-transform duration-700 ease-out" : ""}`} style={{ transform: at ? `translateX(-${at * 100}%)` : undefined }}>
        <div className="relative h-full w-full shrink-0">{children}</div>
        {ids.length > 1 && [...ids.slice(1), ids[0]].map((id, i) => {
          const n = i + 1;
          return (
            <div key={n} aria-hidden className="relative h-full w-full shrink-0 bg-brand-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {(n <= loaded || (n === ids.length && at >= n - 1)) && <img src={fileUrl(id, 640)} srcSet={fileSrcSet(id)} sizes={sizes} alt="" decoding="async" onLoad={() => ready.current.add(n)} className="absolute inset-0 h-full w-full object-cover" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the big photo on a home's page
/** Swipeable photos that also move by themselves, until the person swipes, presses pause or opens one. */
export function PhotoStrip({ count, still = false, className = "", children }: { count: number; still?: boolean; className?: string; children: React.ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"off" | "moving" | "paused">("off");
  useEffect(() => { if (count > 1 && !still && wanted()) setState(paused() ? "paused" : "moving"); }, [count, still]);

  useEffect(() => {
    const el = strip.current;
    if (state !== "moving" || !el) return;
    const photo = (i: number) => el.children[i % count]?.querySelector("img");
    const fetchNext = (i: number) => { const img = photo(i); if (img) img.loading = "eager"; };
    let seen = false, wait = 0, mine = Math.round(el.scrollLeft / (el.clientWidth || 1));
    const io = new IntersectionObserver(([e]) => { seen = e.intersectionRatio >= 0.5; if (seen) fetchNext(mine + 1); }, { threshold: [0, 0.5] });
    io.observe(el);
    const touched = () => { wait = Date.now() + 6000; };
    el.addEventListener("pointerdown", touched, { passive: true });
    el.addEventListener("wheel", touched, { passive: true });
    const t = setInterval(() => {
      if (!seen || covered() || Date.now() < wait || el.querySelector(":focus-visible")) return;
      const now = Math.round(el.scrollLeft / el.clientWidth);
      if (now !== mine) { setState("off"); return; } // they are choosing photos themselves
      const to = (now + 1) % count;
      const img = photo(to);
      if (img && !(img.complete && img.naturalWidth)) return fetchNext(to); // never slide to an empty photo
      mine = to;
      fetchNext(to + 1);
      el.scrollTo({ left: to * el.clientWidth, behavior: "smooth" });
    }, 3500);
    return () => { clearInterval(t); io.disconnect(); el.removeEventListener("pointerdown", touched); el.removeEventListener("wheel", touched); };
  }, [state, count]);

  const toggle = () => {
    const stop = state === "moving";
    try { if (stop) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* private window */ }
    setState(stop ? "paused" : "moving");
  };
  return (
    <div className={`relative ${className}`}>
      <div ref={strip} className="flex h-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]">{children}</div>
      {state !== "off" && (
        <button type="button" onClick={toggle} aria-label={state === "moving" ? "Stop photos moving" : "Let photos move"} className="absolute bottom-7 right-14 flex h-11 w-11 items-center justify-center md:bottom-1 md:right-1">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white">{state === "moving" ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}</span>
        </button>
      )}
    </div>
  );
}
