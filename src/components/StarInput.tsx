import { Star } from "lucide-react";

/** Five stars to tap. Works without JavaScript. */
export function StarInput() {
  return (
    <>
      <div className="flex flex-row-reverse justify-end gap-1 [&>label:has(:checked)~label_svg]:fill-gold-400 [&>label:has(:checked)~label_svg]:text-gold-400">
        {[5, 4, 3, 2, 1].map((n) => (
          <label key={n} className="cursor-pointer">
            <input type="radio" name="rating" value={n} required className="peer sr-only" aria-label={`${n} star${n > 1 ? "s" : ""}`} />
            <Star className="h-8 w-8 text-stone-300 transition peer-checked:fill-gold-400 peer-checked:text-gold-400" />
          </label>
        ))}
      </div>
      <p className="-mt-1 text-[12px] text-stone-500">Tap a star (5 = excellent)</p>
    </>
  );
}

export const StarRow = ({ n }: { n: number }) => (
  <span className="flex items-center gap-0.5" role="img" aria-label={`${n} out of 5 stars`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`h-4 w-4 ${i <= n ? "fill-gold-400 text-gold-400" : "text-stone-200"}`} />)}</span>
);
