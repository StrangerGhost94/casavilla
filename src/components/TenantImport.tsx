"use client";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, CircleDashed } from "lucide-react";
import { addFromSheet, checkSheet } from "@/app/manager/tenants/import/actions";
import { useNudge } from "./client";
import { Spinner } from "./Loaders";
import { Signature } from "./Signature";

const s = (n: number) => (n === 1 ? "" : "s");
/** Keeps what was typed (and the chosen file) when the answer comes back; a plain form action would clear it. */
const keep = (action: (fd: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  startTransition(() => action(fd));
};
const Problem = ({ children }: { children: React.ReactNode }) => <div role="alert" className="rounded-xl bg-maroon-50 p-3 text-sm text-maroon-600">{children}</div>;

/** Steps 2 and 3 of adding tenants from Excel: upload and check, then sign and add. */
export function TenantImport() {
  const [round, setRound] = useState(0);
  return <Steps key={round} again={() => setRound((n) => n + 1)} />;
}

function Steps({ again }: { again: () => void }) {
  const [sheet, check, checking] = useActionState(checkSheet, undefined);
  const [result, add, adding] = useActionState(addFromSheet, undefined);
  useNudge(checking || adding);

  if (result?.added) return (
    <section className="card" aria-live="polite">
      <div className="flex items-center gap-2 text-lg font-semibold text-brand-950"><CheckCircle2 className="h-6 w-6 text-brand-700" /> {result.added.length} tenant{s(result.added.length)} added</div>
      <p className="mt-1 text-sm text-stone-600">
        Their leases and rent are ready. {result.emailed ? `We're emailing ${result.emailed} of them how to sign in.` : "Nobody was emailed. Tenants with an email can sign in with \"Forgot password?\" on the sign-in page."}
      </p>
      <ul className="mt-3 divide-y divide-stone-100 rounded-xl border border-stone-200">
        {result.added.map((a) => <li key={a.leaseId}><Link href={`/manager/tenants/${a.leaseId}`} className="flex flex-wrap justify-between gap-x-3 px-3 py-2.5 text-sm hover:bg-stone-50"><span className="font-medium text-stone-800">{a.name}</span><span className="text-stone-500">{a.where}</span></Link></li>)}
      </ul>
      {!!result.failed?.length && (
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-maroon-600">{result.failed.length} left out</h3>
          <ul className="mt-1 space-y-1 text-sm text-stone-700">{result.failed.map((f) => <li key={f.row}>Row {f.row}{f.name && `, ${f.name}`}: {f.why}.</li>)}</ul>
          <p className="mt-2 text-xs text-stone-500">Correct these in the same sheet and upload it again. People who are already in are skipped.</p>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/manager/tenants" className="btn-primary">See all tenants</Link>
        <button type="button" onClick={again} className="btn-outline">Upload another sheet</button>
      </div>
    </section>
  );

  const rows = sheet?.rows ?? [];
  const ready = rows.filter((r) => r.status === "ready"), bad = rows.filter((r) => r.status === "problem"), done = rows.filter((r) => r.status === "done");
  return (
    <>
      <section className="card">
        <h2 className="h2">2. Upload it to check</h2>
        <form onSubmit={keep(check)} className="mt-3 flex flex-wrap items-center gap-2">
          <input type="file" name="file" required accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="The Excel sheet you filled in" className="input min-w-0 flex-[1_1_16rem] py-2" />
          <button className={sheet?.rows ? "btn-outline" : "btn-primary"} disabled={checking || adding}>{checking ? <Spinner label="Checking…" /> : sheet?.rows ? "Check again" : "Check the sheet"}</button>
        </form>
        {sheet?.error && <div className="mt-3"><Problem>{sheet.error}</Problem></div>}
      </section>

      {sheet?.raw && (
        <section className={`card ${checking ? "opacity-50" : ""}`} aria-live="polite">
          <h2 className="h2">3. Look it over and add them</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {ready.length > 0 && <span className="pill bg-brand-50 text-brand-700">{ready.length} ready</span>}
            {bad.length > 0 && <span className="pill bg-maroon-50 text-maroon-600">{bad.length} to correct</span>}
            {done.length > 0 && <span className="pill bg-stone-100 text-stone-600">{done.length} already added</span>}
          </div>
          {bad.length > 0 && <p className="mt-2 text-sm text-stone-600">Correct these in Excel, save, choose the file again and check again.{ready.length > 0 && " Or add the ready ones now and the rest later."}</p>}
          <ul className="mt-3 divide-y divide-stone-100 rounded-xl border border-stone-200">
            {[...bad, ...ready, ...done].map((r) => (
              <li key={r.row} className="flex gap-3 px-3 py-3 text-sm">
                {r.status === "problem" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-maroon-600" aria-label="To correct" /> : r.status === "ready" ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-label="Ready" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" aria-label="Already added" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap justify-between gap-x-3">
                    <span className="break-words font-semibold text-stone-800">{r.name || "No name"}</span>
                    <span className="text-xs text-stone-500">Row {r.row}</span>
                  </div>
                  <div className="break-words text-stone-600">{[r.where, r.phone].filter(Boolean).join(" · ")}</div>
                  {r.terms && <div className="text-stone-600">{r.terms}</div>}
                  {r.problems.map((p) => <div key={p} className="break-words text-maroon-600">{p}.</div>)}
                  {r.notes.length > 0 && <div className="text-xs text-stone-500">{r.notes.join(" · ")}</div>}
                </div>
              </li>
            ))}
          </ul>

          {ready.length > 0 && (
            <form key={sheet.at} onSubmit={keep(add)} className="mt-4 space-y-4 border-t border-stone-100 pt-4">
              <input type="hidden" name="rows" value={JSON.stringify(sheet.raw)} />
              {sheet.invites ? (
                <fieldset className="space-y-1.5 text-sm">
                  <legend className="mb-1 font-semibold text-brand-950">Email {sheet.invites} tenant{s(sheet.invites)} how to sign in?</legend>
                  <label className="flex items-center gap-2"><input type="radio" name="invite" value="yes" required className="accent-brand-700" /> Yes, email them now</label>
                  <label className="flex items-center gap-2"><input type="radio" name="invite" value="no" required className="accent-brand-700" /> No, not yet</label>
                </fieldset>
              ) : <input type="hidden" name="invite" value="no" />}
              <Signature reasonHint="e.g. existing tenants of Rubaga Court" />
              {result?.error && <Problem>{result.error}</Problem>}
              <button className="btn-primary w-full sm:w-auto" disabled={adding || checking}>{adding ? <Spinner label="Adding… please keep this page open" /> : `Add ${ready.length} tenant${s(ready.length)}`}</button>
            </form>
          )}
        </section>
      )}
    </>
  );
}
