"use client";
import { useState } from "react";

const START: [string, string][] = [
  ["Water off", "Water will be off on "], ["Power off", "Power will be off on "], ["Cleaning", "Cleaning of the shared areas is on "],
  ["Repairs", "Repairs at the building start on "], ["Lock the gate", "Please keep the gate locked at night."],
];

/** The message of a building notice. The usual ones can be tapped as a start, then finished by typing. */
export function NoticeText({ max }: { max: number }) {
  const [text, setText] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Start with">
        {START.map(([label, t]) => <button key={label} type="button" className="chip" onClick={(e) => { setText(t); e.currentTarget.closest("form")?.querySelector("textarea")?.focus(); }}>{label}</button>)}
      </div>
      <textarea name="message" rows={4} required minLength={5} maxLength={max} value={text} onChange={(e) => setText(e.target.value)} className="input" placeholder="e.g. Water will be off on Saturday from 9am to 1pm while the tank is cleaned." aria-label="Message" />
      <p className="text-right text-xs text-stone-500" aria-live="off">{text.length} / {max}</p>
    </div>
  );
}
