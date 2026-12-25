import "server-only";
import { headers } from "next/headers";

/** The visitor's address as Railway's proxy reports it. Used to slow down floods, and kept for a year in the sign-in trail. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0] || "unknown").trim().slice(0, 64);
}
