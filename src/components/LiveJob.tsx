"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Keeps an open job page up to date: every 10 seconds while it is on screen, and at once when the person comes back to it. */
export function LiveJob({ id, at }: { id: number; at: number }) {
  const router = useRouter();
  useEffect(() => {
    let gone = false;
    const check = async () => {
      if (document.hidden) return;
      const r = await fetch(`/api/jobs/${id}/live`, { cache: "no-store" }).catch(() => null);
      if (!r?.ok || gone) return;
      const j = (await r.json()) as { at?: number };
      if (!gone && j.at && j.at !== at) router.refresh();
    };
    const t = setInterval(check, 10_000);
    document.addEventListener("visibilitychange", check);
    return () => { gone = true; clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, [id, at, router]);
  return null;
}
