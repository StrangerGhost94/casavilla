import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/db";

/** Takes out anything that could identify someone: quoted values, emails, long numbers. */
export const maskError = (s: string) => s
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
  .replace(/"[^"\n]{0,300}"|'[^'\n]{0,300}'/g, "[value]")
  .replace(/\+?\d[\d\s-]{5,}\d/g, "[number]")
  .replace(/\s+/g, " ").trim().slice(0, 300);

/** Notes a server error for System health: one row per distinct problem, counting repeats. Never throws. */
export async function recordError(err: unknown, route: string) {
  try {
    const e = err as { name?: string; message?: string; digest?: string };
    const message = maskError(`${e?.name ?? "Error"}: ${e?.message ?? String(err)}`);
    const key = createHash("sha256").update(`${route}|${message.replace(/\d+/g, "#")}`).digest("hex").slice(0, 32);
    const code = e?.digest?.slice(0, 40) ?? null;
    await db.appError.upsert({
      where: { key }, create: { key, message, route: route.slice(0, 120), code },
      update: { count: { increment: 1 }, lastAt: new Date(), code },
    });
  } catch (x) {
    console.error("could not record an error", x);
  }
}

/** Problems seen in the last week, newest first. */
export const recentErrors = () => db.appError.findMany({ where: { lastAt: { gt: new Date(Date.now() - 7 * 86_400_000) } }, orderBy: { lastAt: "desc" }, take: 10 });
