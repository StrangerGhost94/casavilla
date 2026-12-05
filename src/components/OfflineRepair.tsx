"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CloudUpload } from "lucide-react";

/**
 * Repair reports written without a connection: saved on the phone (IndexedDB, with the photo) and sent to
 * /api/offline/repair as soon as the phone is back online. Online, the form works as normal.
 */
type Saved = { key?: number; title: string; description: string; category: string; priority: string; photo: File | null; savedAt: number };

const DB = "cv-outbox", STORE = "repairs", NOTE = "cv-outbox-note";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "key", autoIncrement: true });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}
const add = (s: Saved) => run("readwrite", (st) => st.add(s));
const list = () => run<Saved[]>("readonly", (st) => st.getAll() as IDBRequest<Saved[]>);
const remove = (key: number) => run("readwrite", (st) => st.delete(key));

/** The report form: online it posts as usual; offline it keeps the report on the phone. */
export function OfflineRepairForm({ action, className, children }: { action: (fd: FormData) => Promise<void>; className?: string; children: React.ReactNode }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (navigator.onLine) return;
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const photo = fd.get("photo");
    try {
      await add({
        title: String(fd.get("title") ?? "").trim(), description: String(fd.get("description") ?? "").trim(),
        category: String(fd.get("category") ?? ""), priority: String(fd.get("priority") ?? "normal"),
        photo: photo instanceof File && photo.size ? photo : null, savedAt: Date.now(),
      });
      setSaved(String(fd.get("title") ?? "").trim());
    } catch {
      setError("This phone couldn't save the report. Please try again when you're back online.");
    }
  }

  if (saved)
    return (
      <div className="card mx-auto max-w-2xl text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700"><CloudUpload className="h-6 w-6" /></span>
        <h2 className="h2 mt-3">Saved on your phone</h2>
        <p className="muted mt-1">You&apos;re offline. We&apos;ll send &ldquo;{saved}&rdquo; to CasaVilla automatically as soon as you&apos;re back online. Keep the app installed until then.</p>
        <a href="/tenant" className="btn-primary mt-4">Back to My home</a>
      </div>
    );
  return (
    <form action={action} onSubmit={onSubmit} data-offline-ok className={className}>
      {error && <p className="rounded-xl bg-maroon-50 px-4 py-3 text-sm text-maroon-600">{error}</p>}
      {children}
    </form>
  );
}

/** Sends reports saved offline once the phone is online again (mounted on tenant screens). */
export function RepairOutbox() {
  const router = useRouter();
  const [msg, setMsgState] = useState<string | null>(null);
  // Kept for the next screen too: the report often goes out just as the offline page reloads to the live one.
  const setMsg = (m: string | null) => {
    setMsgState(m);
    try { if (m) sessionStorage.setItem(NOTE, m); else sessionStorage.removeItem(NOTE); } catch {}
  };
  useEffect(() => {
    try { const left = sessionStorage.getItem(NOTE); if (left) setMsgState(left); } catch {}
    if (!("indexedDB" in window)) return;
    let busy = false;
    async function flush() {
      if (busy || !navigator.onLine) return;
      busy = true;
      try {
        for (const r of await list()) {
          const fd = new FormData();
          fd.set("title", r.title); fd.set("description", r.description); fd.set("category", r.category); fd.set("priority", r.priority);
          if (r.photo) fd.set("photo", r.photo, r.photo.name || "photo.jpg");
          const res = await fetch("/api/offline/repair", { method: "POST", body: fd, credentials: "same-origin" });
          if (res.ok) { await remove(r.key!); setMsg(`Your repair report “${r.title}” was sent to CasaVilla.`); router.refresh(); }
          else if (res.status === 400 || res.status === 409) {
            await remove(r.key!);
            const { error } = await res.json().catch(() => ({ error: "" }));
            setMsg(`“${r.title}” couldn't be sent${error ? `: ${error}` : ""}. Please report it again.`);
          } else break; // signed out or server busy: try again later
        }
      } catch { /* still offline: try again later */ } finally { busy = false; }
    }
    flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [router]);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => { setMsgState(null); try { sessionStorage.removeItem(NOTE); } catch {} }, 8000);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <button type="button" role="status" onClick={() => setMsg(null)}
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 rounded-xl bg-brand-800 px-4 py-3 text-left text-sm font-medium text-white shadow-float lg:inset-x-auto lg:bottom-6 lg:right-6 lg:max-w-sm">
      {msg}
    </button>
  );
}
