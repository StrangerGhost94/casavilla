import "server-only";
import { cache } from "react";
import { db } from "@/db";

const DAY = 86400000;

/** Shillings for one US dollar, and when that rate was set. */
export const usdRate = cache(async () => db.fxRate.findUniqueOrThrow({ where: { code: "USD" } }));

/**
 * Once a day: fetches the dollar rate (open.er-api.com, free, no account; nothing about CasaVilla is sent) and moves the
 * shilling figure of every listing priced in dollars that isn't sold yet. The dollar price the seller chose never changes.
 * A missing answer or a jump of more than 20% is refused, and the last good rate stays.
 */
export async function refreshUsdRate(force = false) {
  const now = await db.fxRate.findUnique({ where: { code: "USD" } });
  if (!force && now && Date.now() - now.updatedAt.getTime() < DAY) return null;
  const res = await fetch("https://open.er-api.com/v6/latest/USD", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const j = (await res.json()) as { result?: string; rates?: { UGX?: number } };
  const rate = Number(j.rates?.UGX);
  if (!res.ok || j.result !== "success" || !(rate > 0)) throw new Error("No dollar rate in the answer");
  if (now && Math.abs(rate / now.ugx - 1) > 0.2) throw new Error(`Dollar rate jumped from ${now.ugx} to ${rate}: not used, please check it`);
  await db.$transaction([
    db.fxRate.upsert({ where: { code: "USD" }, create: { code: "USD", ugx: rate, updatedAt: new Date() }, update: { ugx: rate, updatedAt: new Date() } }),
    db.$executeRaw`UPDATE sale_listings SET price = round((usd_price * ${rate}::float8)::numeric) WHERE usd_price IS NOT NULL AND status <> 'sold'`,
  ]);
  return rate;
}
