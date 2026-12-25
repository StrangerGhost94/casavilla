import Link from "next/link";
import { BookOpen } from "lucide-react";
import { GUIDES, type GuideTopic } from "@/lib/guides";

/** Guides that help with what this page is about. */
export function GuideLinks({ topic, skip, title = "Good to know" }: { topic: GuideTopic; skip?: string; title?: string }) {
  const list = GUIDES.filter((g) => g.topics.includes(topic) && g.slug !== skip);
  if (!list.length) return null;
  return (
    <section className="mt-10">
      <h2 className="h2">{title}</h2>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {list.map((g) => (
          <Link key={g.slug} href={`/guides/${g.slug}`} className="flex items-center gap-3 rounded-2xl border border-stone-200/70 bg-white p-3 hover:bg-stone-50">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><BookOpen className="h-4 w-4" /></span>
            <span className="min-w-0 text-sm font-medium text-stone-800">{g.title}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
