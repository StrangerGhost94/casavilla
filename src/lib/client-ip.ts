import "server-only";
import { headers } from "next/headers";

/** The visitor's address as Railway's proxy reports it. Only used to slow down floods; never stored. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0] || "unknown").trim().slice(0, 64);
}
