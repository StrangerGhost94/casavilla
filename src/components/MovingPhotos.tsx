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

/** One glide for every photo in the app: leaves gently, arrives softly. Run by the graphics chip, so scrolling can't make it stutter. */
const GLIDE: KeyframeAnimationOptions = { duration: 1100, easing: "cubic-bezier(.45, .05, .1, 1)" };

// ---------------------------------------------------------------- cards in a list
// The cards on screen take turns, one move at a time, so a page full of homes stays calm to look at.
const onScreen = new Set<{ next: () => void }>();
let timer: ReturnType<typeof setTimeout> | undefined, scrolled = 0;
const TURN = 2400, CALM = 280;
const scrolling = () => { scrolled = Date.now(); };
function tick() {
  // Nothing new starts under a moving finger: the page has the phone's full attention until it rests.
  const rest = CALM - (Date.now() - scrolled);
  if (rest > 0) { timer = setTimeout(tick, rest); return; }
  timer = setTimeout(tick, TURN);
  if (covered() || paused()) return;
  const card = onScreen.values().next().value;
  if (!card) return;
  onScreen.delete(card); onScreen.add(card); // to the back of the queue
  card.next();
}
function join(card: { next: () => void }) {
  onScreen.add(card);
  if (timer) return;
  document.addEventListener("scroll", scrolling, { passive: true, capture: true }); // rows that scroll sideways too
  timer = setTimeout(tick, TURN);
}
function leave(card: { next: () => void }) {
  onScreen.delete(card);
  if (!onScreen.size) { clearTimeout(timer); timer = undefined; document.removeEventListener("scroll", scrolling, { capture: true }); }
}

/**
 * A card's photos, stacked. The new one glides over while the old one drifts back a little beneath it. The cover is there from
 * the start; each next photo is fetched, and unpacked, before its turn, so nothing is drawn for the first time mid-move.
 */
export function CardPhotos({ ids, sizes, children }: { ids: number[]; sizes: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(0); // photos after the cover that have been asked for
  const ready = useRef(new Set<number>());

  useEffect(() => {
    const el = box.current;
    if (ids.length < 2 || !el || !wanted()) return;
    let at = 0, turns = 0, moving: Animation[] = [];
    const layer = (i: number) => el.children[i] as HTMLElement;
    const card = {
      next() {
        // Twice round, then it rests on the cover until it's scrolled back to.
        if (turns >= 2 || moving.length) return;
        const to = (at + 1) % ids.length;
        if (to && !ready.current.has(to)) { setLoaded((n) => Math.max(n, to)); return; } // shows on its next turn
        const old = layer(at), now = layer(to);
        old.style.zIndex = "1"; now.style.zIndex = "2"; now.style.visibility = "visible";
        moving = [
          now.animate([{ transform: "translate3d(100%,0,0)" }, { transform: "translate3d(0,0,0)" }], GLIDE),
          old.animate([{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(-28%,0,0)" }], GLIDE),
        ];
        moving[0].onfinish = () => { if (old !== layer(0)) old.style.visibility = "hidden"; old.style.zIndex = "0"; moving = []; }; // the cover stays, so its description is still read out
        at = to; el.dataset.at = String(at);
        if (to === 0) turns++;
        else if (to + 1 < ids.length) setLoaded((n) => Math.max(n, to + 1));
      },
    };
    const io = new IntersectionObserver(([e]) => {
      if (e.intersectionRatio >= 0.7) { setLoaded((n) => Math.max(n, 1)); join(card); } else { leave(card); if (!e.isIntersecting) turns = 0; }
    }, { threshold: [0, 0.7] });
    io.observe(el);
    return () => {
      io.disconnect(); leave(card);
      for (const m of moving) m.cancel();
      for (let i = 0; i < el.children.length; i++) { layer(i).style.visibility = i ? "hidden" : "visible"; layer(i).style.zIndex = "0"; }
    };
  }, [ids.length]);

  const unpacked = (n: number) => (e: React.SyntheticEvent<HTMLImageElement>) => { const done = () => ready.current.add(n); e.currentTarget.decode().then(done, done); };
  return (
    <div ref={box} data-at="0" className="absolute inset-0 isolate overflow-hidden">
      <div className="absolute inset-0">{children}</div>
      {ids.slice(1).map((id, i) => {
        const n = i + 1;
        return (
          <div key={n} aria-hidden className="invisible absolute inset-0 bg-brand-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {n <= loaded && <img src={fileUrl(id, 640)} srcSet={fileSrcSet(id)} sizes={sizes} alt="" decoding="async" onLoad={unpacked(n)} className="h-full w-full object-cover" />}
          </div>
        );
      })}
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
    let seen = false, wait = 0, land: (() => void) | undefined, mine = Math.round(el.scrollLeft / (el.clientWidth || 1));
    const io = new IntersectionObserver(([e]) => { seen = e.intersectionRatio >= 0.5; if (seen) fetchNext(mine + 1); }, { threshold: [0, 0.5] });
    io.observe(el);
    const touched = () => { wait = Date.now() + 6000; land?.(); };
    el.addEventListener("pointerdown", touched, { passive: true });
    el.addEventListener("wheel", touched, { passive: true });
    const t = setInterval(() => {
      if (!seen || land || covered() || Date.now() < wait || el.querySelector(":focus-visible")) return;
      const now = Math.round(el.scrollLeft / el.clientWidth);
      if (now !== mine) { setState("off"); return; } // they are choosing photos themselves
      const to = (now + 1) % count;
      const img = photo(to);
      if (img && !(img.complete && img.naturalWidth)) return fetchNext(to); // never slide to an empty photo
      mine = to;
      fetchNext(to + 1);
      // Glide the two photos themselves, then move the strip under them in the same instant: smoother than the browser's
      // own scrolling, and after the last photo the first simply follows on instead of everything rushing back.
      const w = el.clientWidth, slide = (c: Element, a: number, b: number) => c.animate([{ transform: `translate3d(${a}px,0,0)` }, { transform: `translate3d(${b}px,0,0)` }], { ...GLIDE, fill: "forwards" });
      const back = to ? 0 : count * w;
      el.style.scrollSnapType = "none"; // or the strip follows the photo it is resting on while that one moves away
      const run = [slide(el.children[now], 0, -w), slide(el.children[to], back, back - w)];
      land = () => { land = undefined; for (const r of run) r.cancel(); el.scrollLeft = to * w; el.style.scrollSnapType = ""; };
      run[0].onfinish = () => land?.();
    }, 3800);
    return () => { land?.(); clearInterval(t); io.disconnect(); el.removeEventListener("pointerdown", touched); el.removeEventListener("wheel", touched); };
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
