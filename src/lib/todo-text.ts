type Row = { key: string; count: number; label: string; group: string };
export type Seen = Record<string, number>;
/** What was waiting when this person was last told, as stored (null: never told). */
export const readSeen = (v: unknown): Seen | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Seen) : null);
export const seenFrom = (rows: Row[]): Seen => Object.fromEntries(rows.filter((r) => r.count > 0).map((r) => [r.key, r.count]));

/** The whole list, grouped as on the dashboard. */
export function todoList(rows: Row[]): string {
  const todo = rows.filter((r) => r.count > 0);
  if (!todo.length) return "To do: nothing is waiting.";
  const groups = [...new Set(todo.map((r) => r.group))];
  return ["To do", ...groups.flatMap((g) => ["", g, ...todo.filter((r) => r.group === g).map((r) => `• ${r.label}: ${r.count}`)])].join("\n");
}

/** Only what grew since last time, or null when nothing did. */
export function newTodos(rows: Row[], seen: Seen): string | null {
  const grew = rows.filter((r) => r.count > (seen[r.key] ?? 0));
  if (!grew.length) return null;
  const rest = rows.filter((r) => r.count > 0 && !grew.includes(r)).length;
  const groups = [...new Set(grew.map((r) => r.group))];
  const line = (r: Row) => { const was = seen[r.key] ?? 0; return `• ${r.label}: ${r.count}${was ? ` (${r.count - was} new)` : ""}`; };
  return ["New to do", ...groups.flatMap((g) => ["", g, ...grew.filter((r) => r.group === g).map(line)]), ...(rest ? ["", `Still waiting from before: ${rest} other thing${rest === 1 ? "" : "s"}.`] : [])].join("\n");
}
