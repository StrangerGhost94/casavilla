import "server-only";

type Kept = { until: number; stale: number; value: Promise<unknown>; renewing?: boolean };
const store = new Map<string, Kept>();
const MOST = 3000;

/**
 * Keeps an answer in this server's memory for a while, so many visitors share one trip to the database.
 * Only for data that is the same for everyone (never someone's own). A failure is never kept.
 * `stale`: for this many seconds more, the old answer is given at once while a new one is fetched behind it, so nobody waits.
 */
export function remember<T>(key: string, seconds: number, load: () => Promise<T>, stale = 0): Promise<T> {
  const now = Date.now(), hit = store.get(key);
  if (hit && hit.until > now) return hit.value as Promise<T>;
  if (hit && hit.stale > now) {
    if (!hit.renewing) {
      hit.renewing = true;
      const value = load();
      // Unless it was forgotten meanwhile (something changed): then this answer may already be out of date.
      value.then(() => { if (store.get(key) === hit) keep(key, value, seconds, stale); }, () => { hit.renewing = false; });
    }
    return hit.value as Promise<T>;
  }
  const value = load();
  keep(key, value, seconds, stale);
  value.catch(() => { if (store.get(key)?.value === value) store.delete(key); });
  return value;
}

function keep(key: string, value: Promise<unknown>, seconds: number, stale: number) {
  const now = Date.now();
  store.delete(key); // to the end of the line: the oldest go first when it is full
  store.set(key, { until: now + seconds * 1000, stale: now + (seconds + stale) * 1000, value });
  if (store.size > MOST) store.delete(store.keys().next().value!);
}

/** Drops what was kept under this name (and names starting with it), after a change. */
export function forget(name: string) {
  for (const k of store.keys()) if (k === name || k.startsWith(`${name}:`)) store.delete(k);
}
