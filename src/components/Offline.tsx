"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CloudUpload, Loader2, WifiOff, XCircle } from "lucide-react";
import { SuccessTick } from "./Motion";
import { clearAll, getSnapshot, kvGet, kvSet, outboxAll, outboxDel, outboxPut, sendOutbox, changed, OUTBOX_SYNC_TAG, type OutboxItem, type OutboxKind } from "@/lib/offline-idb";

/* ------------------------------------------------------------------------------------------------------------
 * Offline support on the app side (see lib/offline-idb.ts for the store, src/sw/sw.ts for the service worker,
 * app/offline for the offline screens).
 * ---------------------------------------------------------------------------------------------------------- */

/** Saves something done without a connection and asks the phone to send it as soon as it can. */
export async function queue(kind: OutboxKind, title: string, form: FormData) {
  const fields: Record<string, string> = {};
  let photo: File | null = null;
  form.forEach((v, k) => { if (typeof v === "string") fields[k] = v; else if (v.size && !photo) photo = v; });
  const p = photo as File | null;
  await outboxPut({ key: crypto.randomUUID(), kind, title, fields, photo: p, photoName: p?.name, createdAt: Date.now(), status: "waiting" });
  changed();
  // Background sync: sent by the phone when the connection is back, even if the app is closed by then.
  try {
    const reg = (await navigator.serviceWorker?.ready) as (ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }) | undefined;
    await reg?.sync?.register(OUTBOX_SYNC_TAG);
  } catch { /* not supported: the app sends it next time it's open online */ }
  if (navigator.onLine) sendOutbox().catch(() => {});
}

/**
 * A form that still works without a connection: online it submits as usual; offline it keeps what was typed on
 * the phone (photo included) and sends it later. Used for repair reports and viewing requests.
 */
export function OutboxForm({ kind, action, title, titleField, saved, className, children }: {
  kind: OutboxKind; action: (fd: FormData) => Promise<void>;
  /** What the person sees in "waiting to send": a fixed title, or the value of one of the form's fields. */
  title?: string; titleField?: string;
  saved: string; className?: string; children: React.ReactNode;
}) {
  const titleOf = (fd: FormData) => (titleField ? String(fd.get(titleField) ?? "").trim() : "") || title || "Your request";
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (navigator.onLine) return;
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try { await queue(kind, titleOf(fd), fd); setDone(titleOf(fd)); } catch { setError(true); }
  }
  if (done)
    return (
      <div className="card text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-brand-700"><CloudUpload className="h-5 w-5" /></span>
        <h2 className="h2 mt-3">Saved on your phone</h2>
        <p className="muted mt-1">You&apos;re offline. &ldquo;{done}&rdquo; {saved}</p>
      </div>
    );
  return (
    <form action={action} onSubmit={onSubmit} data-offline-ok className={className}>
      {error && <p className="rounded-xl bg-maroon-50 px-4 py-3 text-sm text-maroon-600">This phone couldn&apos;t save it. Please try again when you&apos;re back online.</p>}
      {children}
    </form>
  );
}

/**
 * Keeps the person's data on the phone for offline use (tenants and landlords), refreshed at most every
 * 2 minutes while online. Someone else signing in on the phone wipes the previous person's data and outbox.
 */
export function OfflineSync({ who, role }: { who: string; role: string }) {
  useEffect(() => {
    if (!("indexedDB" in window)) return;
    (async () => {
      const before = await kvGet<string>("who").catch(() => undefined);
      if (before && before !== who) await clearAll();
      await kvSet("who", who);
      if (role !== "tenant" && role !== "landlord") return; // office, providers, agents: nothing kept
      await migrateOldOutbox();
      const s = await getSnapshot();
      if (!navigator.onLine || (s && s.who === who && Date.now() - s.savedAt < 120_000)) return;
      const res = await fetch("/api/offline/data", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) return;
      const fresh = await res.json();
      if (fresh.who === who) { await kvSet("snapshot", fresh); changed(); }
    })().catch(() => {});
  }, [who, role]);
  return null;
}

/** Repair reports saved by the first offline version (a separate store) move into the outbox. */
async function migrateOldOutbox() {
  if (!indexedDB.databases) return;
  const dbs = await indexedDB.databases();
  if (!dbs.some((d) => d.name === "cv-outbox")) return;
  const old = await new Promise<{ key?: number; title: string; description: string; category: string; priority: string; photo: File | null; savedAt: number }[]>((resolve) => {
    const r = indexedDB.open("cv-outbox", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("repairs", { keyPath: "key", autoIncrement: true });
    r.onsuccess = () => { const g = r.result.transaction("repairs").objectStore("repairs").getAll(); g.onsuccess = () => { r.result.close(); resolve(g.result); }; g.onerror = () => resolve([]); };
    r.onerror = () => resolve([]);
  });
  for (const o of old) {
    await outboxPut({ key: crypto.randomUUID(), kind: "repair", title: o.title, createdAt: o.savedAt, status: "waiting",
      fields: { title: o.title, description: o.description, category: o.category, priority: o.priority }, photo: o.photo, photoName: o.photo?.name });
  }
  indexedDB.deleteDatabase("cv-outbox");
  if (old.length) changed();
}

/**
 * The small status pill: "Offline", "2 waiting to send", "Sending…", "Sent to CasaVilla", or what couldn't be
 * sent. It also sends the outbox when the app is open online (for phones without background sync), and on a
 * saved copy of a public page it holds back forms and reloads once the site answers again.
 */
export function StatusPill() {
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [savedCopy, setSavedCopy] = useState<number | null>(null);
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (!("indexedDB" in window)) return;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const st = nav?.serverTiming?.find((s) => s.name === "cv-offline");
    if (st) setSavedCopy(Number(st.description) || 0);
    let alive = true;
    const load = () => outboxAll().then((all) => { if (alive) setItems(all); }).catch(() => {});
    const send = async () => {
      if (!navigator.onLine) return;
      const waiting = (await outboxAll().catch(() => [])).filter((i) => i.status === "waiting");
      if (!waiting.length) return;
      setBusy(true);
      const r = await sendOutbox().catch(() => null);
      setBusy(false);
      if (r?.sent.length) { setSent(r.sent.length === 1 ? `“${r.sent[0].title}” sent to CasaVilla` : `${r.sent.length} items sent to CasaVilla`); router.refresh(); }
      load();
    };
    const net = () => { setOnline(navigator.onLine); if (navigator.onLine) send(); };
    setOnline(navigator.onLine);
    load(); send();
    let ch: BroadcastChannel | null = null;
    try { ch = new BroadcastChannel("cv-offline"); ch.onmessage = () => load(); } catch {}
    window.addEventListener("online", net); window.addEventListener("offline", net);
    // Messages from the service worker after a background send.
    const fromSw = (e: MessageEvent) => { if (e.data?.type === "outbox-sent") { setSent(e.data.text); load(); router.refresh(); } };
    navigator.serviceWorker?.addEventListener("message", fromSw);
    return () => { alive = false; ch?.close(); window.removeEventListener("online", net); window.removeEventListener("offline", net); navigator.serviceWorker?.removeEventListener("message", fromSw); };
  }, [router]);

  // A saved copy of a public page: hold back forms (except ones that work offline), reload when the site answers.
  useEffect(() => {
    if (savedCopy === null) return;
    const onSubmit = (e: SubmitEvent) => {
      if ((e.target as HTMLElement | null)?.closest("[data-offline-ok]")) return;
      e.preventDefault(); e.stopPropagation(); setBlocked(true); setTimeout(() => setBlocked(false), 3500);
    };
    let gone = false;
    const check = () => { fetch("/manifest.webmanifest", { cache: "no-store" }).then((r) => { if (r.ok && !gone) location.reload(); }).catch(() => {}); };
    const leaving = () => { gone = true; };
    const ping = setInterval(check, 10000);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("online", check); window.addEventListener("pagehide", leaving);
    return () => { document.removeEventListener("submit", onSubmit, true); window.removeEventListener("online", check); window.removeEventListener("pagehide", leaving); clearInterval(ping); };
  }, [savedCopy]);

  useEffect(() => { if (!sent) return; const t = setTimeout(() => setSent(null), 5000); return () => clearTimeout(t); }, [sent]);

  const waiting = items.filter((i) => i.status === "waiting").length;
  const failed = items.filter((i) => i.status === "failed");
  const offline = !online || savedCopy !== null;
  const when = savedCopy ? new Date(savedCopy).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null;

  let pill: { tone: string; icon: React.ReactNode; text: string } | null = null;
  if (sent) pill = { tone: "bg-brand-800 text-white", icon: <SuccessTick className="h-3.5 w-3.5" />, text: sent };
  else if (busy) pill = { tone: "bg-brand-800 text-white", icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: "Sending…" };
  else if (failed.length) pill = { tone: "bg-maroon-700 text-white", icon: <XCircle className="h-3.5 w-3.5" />, text: `${failed.length} couldn't be sent — tap` };
  else if (offline) pill = { tone: "bg-stone-800 text-white", icon: <WifiOff className="h-3.5 w-3.5" />, text: `Offline${when ? ` · saved ${when}` : ""}${waiting ? ` · ${waiting} waiting to send` : ""}` };
  else if (waiting) pill = { tone: "bg-gold-600 text-white", icon: <CloudUpload className="h-3.5 w-3.5" />, text: `${waiting} waiting to send` };

  return (
    <>
      {pill && (
        <button type="button" onClick={() => failed.length && setOpen((o) => !o)} role="status"
          className={`no-print fixed left-1/2 top-[calc(env(safe-area-inset-top)+8px)] z-[9999] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-1.5 truncate rounded-full px-3 py-1.5 text-[11px] font-semibold shadow-float ${pill.tone}`}>
          {pill.icon}<span className="truncate">{pill.text}</span>
        </button>
      )}
      {open && failed.length > 0 && (
        <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+48px)] z-[9999] mx-auto max-w-md rounded-2xl bg-white p-4 shadow-float">
          <div className="text-sm font-semibold text-brand-950">Couldn&apos;t be sent</div>
          <ul className="mt-2 space-y-2">
            {failed.map((f) => (
              <li key={f.key} className="flex items-start gap-2 text-sm">
                <div className="min-w-0 flex-1"><div className="truncate font-medium text-stone-800">{f.title}</div><div className="text-xs text-maroon-600">{f.error}</div></div>
                <button type="button" onClick={async () => { await outboxDel(f.key); changed(); }} className="btn-ghost btn-sm">Remove</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {blocked && (
        <div role="alert" className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[9999] mx-auto max-w-md rounded-xl bg-maroon-700 px-4 py-3 text-sm font-medium text-white shadow-float">
          You&apos;re offline — this needs a connection. Try again when you&apos;re back online.
        </div>
      )}
    </>
  );
}
