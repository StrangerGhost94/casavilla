"use client";
import { useEffect, useRef, useState } from "react";

const COMMON: Record<string, string[]> = {
  Cleaning: ["Shared area needs cleaning", "Rubbish not collected"],
  Plumbing: ["Tap is leaking", "No water", "Toilet is blocked", "Toilet won't flush", "Sink is blocked", "Water heater not working"],
  Electrical: ["No power", "Socket not working", "Light not working", "Breaker keeps tripping"],
  Structural: ["Roof is leaking", "Crack in the wall", "Damp on the wall", "Broken window"],
  "Pest control": ["Cockroaches", "Rats or mice", "Bedbugs", "Termites"],
  Carpentry: ["Door won't close", "Lock is broken", "Cupboard is broken"],
  Painting: ["Paint is peeling", "Walls need repainting"],
  Security: ["Gate is broken", "Security light is off", "Lost keys"],
  Gardening: ["Grass is overgrown", "Tree needs cutting"],
};

/** The short title of a repair. The usual problems for the chosen kind of work can be tapped instead of typed. */
export function RepairTitle() {
  const box = useRef<HTMLInputElement>(null);
  const [cat, setCat] = useState("Plumbing");
  const [title, setTitle] = useState("");
  useEffect(() => {
    const form = box.current?.form;
    if (!form) return;
    const sync = () => { const v = new FormData(form).get("category"); if (v) setCat(String(v)); };
    sync();
    form.addEventListener("change", sync);
    return () => form.removeEventListener("change", sync);
  }, []);
  const ideas = COMMON[cat] ?? [];
  return (
    <div className="space-y-2">
      {ideas.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Common problems">
          {ideas.map((t) => <button key={t} type="button" aria-pressed={title === t} onClick={() => setTitle(title === t ? "" : t)} className={title === t ? "chip-active" : "chip"}>{t}</button>)}
        </div>
      )}
      <input ref={box} name="title" value={title} onChange={(e) => setTitle(e.target.value)} className="input" placeholder={ideas.length ? "Tap one above, or type your own" : "Short title, e.g. Kitchen tap is leaking"} aria-label="Short title" required />
    </div>
  );
}
