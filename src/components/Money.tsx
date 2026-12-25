import { group } from "@/lib/amount";

/**
 * A box for an amount of money. Takes "500k", "1.5m" or "1,500,000" and shows the commas (FormHelp does the work, so
 * this stays usable on server pages). The server reads the same styles, see lib/amount.ts.
 */
export function Money({ min, max, defaultValue, className = "input", ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "min" | "max" | "defaultValue" | "type"> & { min?: number; max?: number; defaultValue?: number | string | null }) {
  const start = typeof defaultValue === "number" ? group(defaultValue) : defaultValue ?? undefined;
  return <input {...p} {...(p.value === undefined ? { defaultValue: start } : {})} type="text" inputMode={p.inputMode ?? "numeric"} autoComplete="off" data-amount="" data-min={min} data-max={max} className={className} />;
}
