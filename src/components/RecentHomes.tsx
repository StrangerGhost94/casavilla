"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { noteHome, seenHomes } from "@/lib/recent-homes";
import { fileUrl } from "@/lib/file-url";

/** On a home's page: remembers, on this phone, that it was looked at. */
export function SeenHome({ k }: { k: string }) {
  useEffect(() => noteHome(k), [k]);
  return null;
}

type Card = { k: string; href: string; price: string; title: string; where: string; photoId: number | null };

/** "Recently viewed" on the home page: nobody should have to remember which home it was. Homes no longer on offer drop out. */
export function RecentHomes() {
  const [homes, setHomes] = useState<Card[]>([]);
  useEffect(() => {
    const seen = seenHomes();
    if (!seen.length) return;
    let gone = false;
    fetch(`/api/recent?homes=${seen.map((x) => x.k).join(",")}`).then((r) => (r.ok ? r.json() : [])).then((h: Card[]) => { if (!gone) setHomes(h); }).catch(() => {});
    return () => { gone = true; };
  }, []);
  if (!homes.length) return null;
  return (
    <section className="mt-8" aria-labelledby="seen-h">
      <h2 id="seen-h" className="mb-3 text-lg font-bold text-brand-950">Recently viewed</h2>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 [scrollbar-width:none]">
        {homes.map((h) => (
          <Link key={h.k} href={h.href} className="card flex w-[17rem] shrink-0 snap-start items-center gap-3 p-2.5 transition active:scale-[0.99]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {h.photoId ? <img src={fileUrl(h.photoId, 320)} alt="" loading="lazy" decoding="async" className="h-16 w-16 shrink-0 rounded-xl bg-stone-100 object-cover" /> : <span className="h-16 w-16 shrink-0 rounded-xl bg-brand-50" />}
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold text-brand-950">{h.price}</span>
              <span className="block truncate text-xs font-medium text-stone-700">{h.title}</span>
              <span className="block truncate text-xs text-stone-500">{h.where}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
