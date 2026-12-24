import "server-only";

const store = new Map<string, { until: number; value: Promise<unknown> }>();
/**
 * Keeps an answer in this server's memory for a short while, so many visitors share one trip to the database.
 * Only for public data with a small, fixed set of keys. A failure is never kept.
 */
export function remember<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.until > Date.now()) return hit.value as Promise<T>;
  const value = load();
  store.set(key, { until: Date.now() + seconds * 1000, value });
  value.catch(() => { if (store.get(key)?.value === value) store.delete(key); });
  return value;
}
