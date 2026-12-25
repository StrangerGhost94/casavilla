/**
 * Reads an amount however people write it: "1,500,000", "1.5m", "500k", "UGX 500 000", "800.000/=".
 * Null when it isn't an amount. With `decimals`, "1.250" is one and a quarter; without, it is 1,250.
 */
export function readAmount(raw: unknown, decimals = false): number | null {
  const s = String(raw ?? "").toLowerCase().replace(/\s+/g, "")
    .replace(/^(ugx|ush|ugs|shs|sh|usd|us\$|\$)[.:]?/, "").replace(/(\/[=-]|=|ugx|ush|shs|usd)$/, "");
  const m = s.match(/^(-?)(\d[\d.,]*)(k|thousand|m|mn|mil|mill|million|millions|b|bn|billion|billions)?$/);
  if (!m) return null;
  let d = m[2];
  const size = m[3] ? ({ k: 1e3, t: 1e3, m: 1e6, b: 1e9 } as Record<string, number>)[m[3][0]] : 1;
  const dots = d.split(".").length - 1;
  if (dots > 1 || (dots === 1 && size === 1 && !decimals)) {
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(d)) d = d.replace(/\./g, ""); // 1.500.000
    else if (dots > 1) return null;
  }
  if (/^\d+,\d{1,2}$/.test(d)) { if (size === 1) return null; d = d.replace(",", "."); } // 1,5m, but "1,5" alone could mean anything
  const n = Number(d.replace(/,/g, ""));
  return Number.isFinite(n) ? (m[1] ? -1 : 1) * (Math.round(n * size * 1000) / 1000) : null;
}

/** 1500000 → "1,500,000", the way every amount box shows it. */
export const group = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "" : n.toLocaleString("en-US"));
/** Groups what is being typed; anything with letters or a decimal point is left alone until they finish. */
export const groupTyped = (v: string) => (/^[\d,\s]*\d[\d,\s]*$/.test(v) ? group(Number(v.replace(/\D/g, "").slice(0, 13))) : v);
