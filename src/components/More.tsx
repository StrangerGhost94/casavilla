import { ChevronDown } from "lucide-react";

/** The less-used part of a form, folded. `hint` says what is inside, or what is already set, so nothing is hidden by surprise. */
export function More({ title, hint, open, className = "", children }: { title: string; hint?: React.ReactNode; open?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <details open={open} className={`group/more rounded-xl border border-stone-200 bg-white ${className}`}>
      <summary className="flex min-h-[2.75rem] cursor-pointer list-none items-center gap-3 px-3 py-2">
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-brand-900">{title}</span>{hint && <span className="block text-xs text-stone-500">{hint}</span>}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-stone-400 transition-transform duration-200 group-open/more:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-stone-100 p-3">{children}</div>
    </details>
  );
}
