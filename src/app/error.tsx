"use client";
import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { reportCrash } from "@/lib/report-crash";

// Friendly screen for unexpected problems (instead of a blank "Application error" page).
export default function Error({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => reportCrash(error), [error]);
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center px-8 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-480.webp" width={720} height={350} alt="CasaVilla" className="h-16 w-auto" />
      <h1 className="mt-8 text-xl font-bold text-brand-950">Something went wrong</h1>
      <p className="mt-2 max-w-xs text-sm text-stone-500">This page stopped working. If you had just saved or sent something, it may have gone through: open the page again and check before repeating it. If this keeps happening, contact CasaVilla on WhatsApp +256 776 593 482.</p>
      {error.digest && <p className="mt-2 text-xs text-stone-500">Problem code: <span className="select-all font-mono">{error.digest}</span></p>}
      <div className="mt-6 flex gap-2">
        <button type="button" onClick={() => location.reload()} className="btn-primary"><RefreshCw className="h-4 w-4" /> Open the page again</button>
        {/* A full load, not a Link: the part that changes pages may be what broke. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="btn-outline">Home</a>
      </div>
    </main>
  );
}
