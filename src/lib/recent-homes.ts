/** Homes this phone opened lately. Kept on the phone only, never on the person's account. */
const KEY = "cv-seen", MOST = 8, DAYS = 30;
export const RECENT = /^(rent|stay|sale)-\d{1,9}$/;
type Seen = { k: string; at: number };

export function clean(raw: unknown, now = Date.now()): Seen[] {
  return (Array.isArray(raw) ? raw : []).filter((x): x is Seen => !!x && RECENT.test(x.k) && typeof x.at === "number" && now - x.at < DAYS * 86_400_000).slice(0, MOST);
}
export const seenHomes = (): Seen[] => { try { return clean(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { return []; } };
export function noteHome(k: string) {
  try { localStorage.setItem(KEY, JSON.stringify([{ k, at: Date.now() }, ...seenHomes().filter((x) => x.k !== k)].slice(0, MOST))); } catch { /* private window */ }
}
