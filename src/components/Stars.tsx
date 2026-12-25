import { Star } from "lucide-react";

/** "★ 4.6 (12)" — or "New on CasaVilla" before anyone has rated them. */
export function Stars({ rating, count, className = "" }: { rating: number | null; count: number; className?: string }) {
  if (!rating || !count) return <span className={`text-xs text-stone-500 ${className}`}>New on CasaVilla</span>;
  return (
    <span className={`inline-flex items-center gap-1 text-xs ${className}`}>
      <Star className="h-3.5 w-3.5 fill-gold-400 text-gold-400" />
      <b className="text-stone-800">{rating.toFixed(1)}</b>
      <span className="text-stone-500">({count})</span>
    </span>
  );
}
