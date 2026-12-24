"use client";
import { useState } from "react";

/** Period picker for reports. The two dates only appear for "Custom dates". */
export function PeriodFields({ preset, presets, from, to }: { preset: string; presets: readonly (readonly [string, string])[]; from?: string; to?: string }) {
  const [value, setValue] = useState(preset);
  return (
    <>
      <select name="period" aria-label="Period" value={value} onChange={(e) => setValue(e.target.value)} className="input col-span-2 sm:col-span-1">{presets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {value === "custom" && (
        <>
          <label className="text-xs font-medium text-stone-600">From<input type="date" name="from" defaultValue={from} required className="input mt-1" /></label>
          <label className="text-xs font-medium text-stone-600">To<input type="date" name="to" defaultValue={to} required className="input mt-1" /></label>
        </>
      )}
    </>
  );
}
