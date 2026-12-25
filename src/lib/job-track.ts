/** Where a job is on its way from booked to finished. Pure, so the page, the lists and the tests agree. */
export type Task = { label: string; done: boolean };
type J = {
  status: string; createdAt: Date; acceptedAt: Date | null; onWayAt: Date | null; etaMinutes: number | null; arrivedAt: Date | null; startedAt: Date | null; completedAt: Date | null; tasks?: unknown;
};
export type Step = { key: string; label: string; at: Date | null; state: "done" | "now" | "next" };

export const tasksOf = (j: { tasks?: unknown }): Task[] => (Array.isArray(j.tasks) ? (j.tasks as Task[]) : []);
/** Cleared when a job starts over: another provider, declined, or reopened. */
export const FRESH_TRACK = { acceptedAt: null, onWayAt: null, etaMinutes: null, arrivedAt: null, startedAt: null };

export function track(j: J, who = "The provider"): { steps: Step[]; percent: number; headline: string } | null {
  if (j.status === "cancelled") return null;
  // `at`: the last step that has happened. Older jobs have no times for each step, only their status.
  const at = j.status === "done" ? 5 : j.status === "open" || j.status === "assigned" ? 0 : j.status === "in_progress" || j.startedAt ? 4 : j.arrivedAt ? 3 : j.onWayAt ? 2 : j.status === "accepted" || j.acceptedAt ? 1 : 0;
  const tasks = tasksOf(j), ticked = tasks.filter((t) => t.done).length;
  const working = tasks.length ? ticked / tasks.length : 0.4;
  const percent = at === 5 ? 100 : at === 4 ? Math.round(72 + 24 * working) : [j.status === "open" ? 4 : 10, 28, 45, 60][at];
  const eta = j.onWayAt && j.etaMinutes ? new Date(j.onWayAt.getTime() + j.etaMinutes * 60000) : null;
  const clock = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Kampala" });
  const headline = j.status === "quoted" ? "Price waiting for approval"
    : at === 5 ? "Finished"
    : at === 4 ? (tasks.length ? `Working: ${ticked} of ${tasks.length} done` : "Work in progress")
    : at === 3 ? `${who} has arrived`
    : at === 2 ? (eta ? `On the way, there about ${clock(eta)}` : `${who} is on the way`)
    : at === 1 ? `${who} accepted the job`
    : j.status === "open" ? "Finding a provider" : `Waiting for ${who} to accept`;
  const defs: [string, string, Date | null][] = [
    ["booked", "Booked", j.createdAt], ["accepted", "Accepted", j.acceptedAt], ["onway", "On the way", j.onWayAt],
    ["arrived", "Arrived", j.arrivedAt], ["working", "Working", j.startedAt], ["done", "Finished", j.status === "done" ? j.completedAt : null],
  ];
  return { percent, headline, steps: defs.map(([key, label, t], i) => ({ key, label, at: t, state: i < at || at === 5 ? "done" : i === at ? "now" : "next" })) };
}
