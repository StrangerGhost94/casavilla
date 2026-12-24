import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { handleMessage, reply, telegramConfigured, webhookSecret } from "@/lib/telegram";

const digest = (s: string) => createHash("sha256").update(s).digest();

// Telegram calls this when someone writes to the bot. Only calls carrying our secret are read.
export async function POST(req: Request) {
  const got = req.headers.get("x-telegram-bot-api-secret-token");
  if (!telegramConfigured() || !got || !timingSafeEqual(digest(got), digest(webhookSecret()))) return new NextResponse("Unauthorized", { status: 401 });
  const m = (await req.json().catch(() => null))?.message as { text?: unknown; chat?: { id?: unknown; type?: unknown } } | undefined;
  if (typeof m?.text === "string" && m.chat?.id != null) {
    const chatId = String(m.chat.id);
    const answer = await handleMessage(chatId, m.chat.type === "private", m.text);
    // A reply that can't be sent must not make Telegram repeat the message.
    if (answer) await reply(chatId, answer).catch((e) => console.error("telegram reply", (e as Error).message));
  }
  return NextResponse.json({ ok: true });
}
