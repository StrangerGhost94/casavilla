import { NextResponse } from "next/server";
import { recordCrash } from "@/lib/app-errors";
import { clientIp } from "@/lib/client-ip";
import { allow } from "@/lib/throttle";

/** A page that broke on someone's phone or computer (see lib/report-crash). Only our own pages may report, and only so many. */
export async function POST(req: Request) {
  const done = new NextResponse(null, { status: 204 });
  if (req.headers.get("sec-fetch-site") !== "same-origin" && req.headers.get("sec-fetch-site") !== null) return done;
  if (!allow(`crash:${await clientIp()}`, 10, 60) || !allow("crash:all", 200, 60)) return done;
  const raw = await req.text().catch(() => "");
  if (!raw || raw.length > 4000) return done;
  try {
    const { m, s, p } = JSON.parse(raw) as { m: unknown; s: unknown; p: unknown };
    if (typeof m === "string" && typeof p === "string") await recordCrash(m, typeof s === "string" ? s : "", p);
  } catch { /* not ours */ }
  return done;
}
