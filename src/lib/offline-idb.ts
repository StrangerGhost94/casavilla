/**
 * The phone's own store for offline use, shared by the app and the service worker (src/sw/sw.ts):
 *  - kv: the person's saved data ("snapshot", from /api/offline/data) and whose it is ("who").
 *  - outbox: things done without a connection (repair reports, viewing requests, enquiries), sent to /api/outbox
 *    when the phone is back online, by background sync even with the app closed, or by the app when it opens.
 * Everything is wiped when the person signs out or someone else signs in; saved data expires after 30 days.
 * No React and no page APIs here, so it also runs inside the service worker.
 */
export const OUTBOX_SYNC_TAG = "cv-outbox";
export const MAX_AGE = 30 * 86_400_000;
export type OutboxKind = "repair" | "viewing" | "enquiry";
export type OutboxItem = {
  key: string; kind: OutboxKind; title: string; fields: Record<string, string>;
  photo?: Blob | null; photoName?: string; createdAt: number; status: "waiting" | "failed"; error?: string;
};
export type Saved<T = unknown> = { who: string; savedAt: number; data: T };

const DB = "cv-offline";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("outbox", { keyPath: "key" }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run<T>(store: "kv" | "outbox", mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export const kvGet = <T>(k: string) => run<T | undefined>("kv", "readonly", (s) => s.get(k) as IDBRequest<T | undefined>);
export const kvSet = (k: string, v: unknown) => run("kv", "readwrite", (s) => { s.put(v, k); });
export const kvDel = (k: string) => run("kv", "readwrite", (s) => { s.delete(k); });
export const outboxAll = () => run<OutboxItem[]>("outbox", "readonly", (s) => s.getAll() as IDBRequest<OutboxItem[]>);
export const outboxPut = (item: OutboxItem) => run("outbox", "readwrite", (s) => { s.put(item); });
export const outboxDel = (key: string) => run("outbox", "readwrite", (s) => { s.delete(key); });

/** Forgets everything on this phone (sign-out, someone else signed in). */
export async function clearAll() {
  await run("kv", "readwrite", (s) => { s.clear(); });
  await run("outbox", "readwrite", (s) => { s.clear(); });
  changed();
}

/** The saved data, unless it's older than 30 days (then it's removed). */
export async function getSnapshot<T>(): Promise<Saved<T> | null> {
  const s = await kvGet<Saved<T>>("snapshot").catch(() => undefined);
  if (!s) return null;
  if (Date.now() - s.savedAt > MAX_AGE) { await kvDel("snapshot").catch(() => {}); return null; }
  return s;
}

/** Tells every open screen (and the status pill) that the outbox or saved data changed. */
export function changed() {
  try { const c = new BroadcastChannel("cv-offline"); c.postMessage({ type: "changed" }); c.close(); } catch { /* old browser */ }
}

let sending: Promise<{ sent: OutboxItem[]; failed: OutboxItem[]; waiting: number }> | null = null;

/**
 * Sends what's waiting. Done items are removed; refused ones (e.g. the home is no longer available) are kept
 * as "failed" with the reason, for the person to see; on no connection or a server hiccup it stops and keeps the
 * rest for later. The server ignores repeats (each item has its own key), so sending twice is harmless.
 */
export function sendOutbox(): Promise<{ sent: OutboxItem[]; failed: OutboxItem[]; waiting: number }> {
  if (sending) return sending;
  sending = (async () => {
    const sent: OutboxItem[] = [], failed: OutboxItem[] = [];
    const items = (await outboxAll()).filter((i) => i.status === "waiting").sort((a, b) => a.createdAt - b.createdAt);
    let waiting = items.length;
    for (const item of items) {
      if (Date.now() - item.createdAt > MAX_AGE) {
        await outboxPut({ ...item, status: "failed", error: "Not sent within 30 days. Please do it again." });
        failed.push(item); waiting--; continue;
      }
      const fd = new FormData();
      fd.set("key", item.key); fd.set("kind", item.kind);
      for (const [k, v] of Object.entries(item.fields)) fd.set(k, v);
      if (item.photo) fd.set("photo", item.photo, item.photoName || "photo.jpg");
      let res: Response;
      try { res = await fetch("/api/outbox", { method: "POST", body: fd, credentials: "same-origin" }); } catch { break; }
      if (res.ok) { await outboxDel(item.key); sent.push(item); waiting--; continue; }
      if (res.status >= 500) break;
      const { error } = await res.json().catch(() => ({ error: "" }));
      const why = res.status === 401 ? "Sign in again, then it will be sent." : error || "CasaVilla couldn't accept this.";
      await outboxPut({ ...item, status: res.status === 401 ? "waiting" : "failed", error: why });
      if (res.status === 401) break;
      failed.push(item); waiting--;
    }
    if (sent.length || failed.length) changed();
    return { sent, failed, waiting };
  })().finally(() => { sending = null; });
  return sending;
}
