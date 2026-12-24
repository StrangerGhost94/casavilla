import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { verifyCharge } from "@/lib/momo";
import { completePayment, failPayment } from "@/lib/billing";
import { confirmBooking, failBooking } from "@/lib/stays";
import { completeBuildPayment, failBuildPayment } from "@/lib/build-sites";

/** Compared in constant time, so the reply time gives nothing away. */
const digest = (s: string) => createHash("sha256").update(s).digest();
const sameSecret = (got: string | null, want: string | undefined) => !!got && !!want && timingSafeEqual(digest(got), digest(want));

// Flutterwave calls this when a mobile money charge settles. We never trust the body:
// we check the secret hash, then re-verify the transaction with Flutterwave.
export async function POST(req: Request) {
  if (!sameSecret(req.headers.get("verif-hash"), process.env.FLW_WEBHOOK_HASH)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const body = await req.json().catch(() => null);
  const ref = body?.data?.tx_ref || body?.txRef;
  if (!ref) return NextResponse.json({ ok: true });
  if (String(ref).startsWith("BK")) {
    const b = await db.booking.findUnique({ where: { reference: String(ref) } });
    if (b && ["pending", "expired"].includes(b.status) && !b.paidAt) {
      const r = await verifyCharge(b.reference, b.total);
      if (r === "success") await confirmBooking(b.id);
      if (r === "failed") await failBooking(b.id);
    }
    return NextResponse.json({ ok: true });
  }
  if (String(ref).startsWith("CP")) {
    const bp = await db.buildPayment.findUnique({ where: { reference: String(ref) } });
    if (bp && bp.status === "pending") {
      const r = await verifyCharge(bp.reference, bp.amount);
      if (r === "success") await completeBuildPayment(bp.id);
      if (r === "failed") await failBuildPayment(bp.id);
    }
    return NextResponse.json({ ok: true });
  }
  const p = await db.payment.findUnique({ where: { reference: String(ref) } });
  if (!p || p.status !== "pending") return NextResponse.json({ ok: true });
  const result = await verifyCharge(p.reference, p.amount);
  if (result === "success") await completePayment(p.id);
  if (result === "failed") await failPayment(p.id);
  return NextResponse.json({ ok: true });
}
