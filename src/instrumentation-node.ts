import { runHousekeeping } from "@/lib/housekeeping";
import { todoAlerts } from "@/lib/todo-alerts";
import { recordError } from "@/lib/app-errors";
export { recordError } from "@/lib/app-errors";

/**
 * Rent charges, reminders and queued messages go out even if nobody opens the app. It checks every 10 minutes, but
 * only the first check in each hour does the work (see lib/housekeeping).
 */
export function startTimer() {
  const timers = globalThis as unknown as { cvSweep?: NodeJS.Timeout };
  if (process.env.NODE_ENV !== "production" || timers.cvSweep) return;
  const run = () => { runHousekeeping().catch((e) => console.error("housekeeping", e)); };
  timers.cvSweep = setInterval(run, 10 * 60_000);
  setTimeout(run, 30_000);
  // New to-dos reach the office's Telegram within 5 minutes.
  setInterval(() => { todoAlerts().catch((e) => { console.error("to-do alerts", e); void recordError(e, "background: to-do alerts"); }); }, 5 * 60_000);
}
