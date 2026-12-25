import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/db";
import { audit } from "./audit";
import { SITE } from "./seo";

/**
 * Important alerts on Telegram, for super admins and approved service providers who connect their own account from
 * Profile. Free. Each gets only their own: directors the office's, providers their bookings, orders and jobs.
 * Needs one Railway variable: TELEGRAM_BOT_TOKEN, from @BotFather (see docs/MESSAGING.md). Without it nothing shows
 * and nothing is sent. Telegram is another company, so phone numbers and emails are taken out of every message, and
 * nothing can be approved from Telegram: the button opens CasaVilla, where the person signs with their password.
 */
export const telegramConfigured = () => !!process.env.TELEGRAM_BOT_TOKEN;

/** Who can have Telegram alerts. */
export const telegramFor = (u: { role: string; superAdmin: boolean; status: string }) => u.status === "active" && (u.role === "provider" || (u.role === "manager" && u.superAdmin));
const ALLOWED: Prisma.UserWhereInput = { status: "active", OR: [{ role: "provider" }, { role: "manager", superAdmin: true }] };

const CODE_MINUTES = 15;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
/** Telegram sends this back with every message, which proves the message came from Telegram. */
export const webhookSecret = () => createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`telegram:${process.env.TELEGRAM_BOT_TOKEN}`).digest("hex");

export const maskContacts = (s: string) => s
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
  .replace(/(?:\+?256|\b0)[\s-]?\d(?:[\s-]?\d){7,8}\b/g, "[phone]");

class TelegramError extends Error { constructor(public code: number, message: string, public retryAfter?: number) { super(message); } }

/** The token is part of the address, so errors never include the address. */
async function call<T>(method: string, body: object = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new TelegramError(0, `Telegram ${method}: no answer`);
  }
  const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; parameters?: { retry_after?: number } };
  if (!j.ok) throw new TelegramError(res.status, `Telegram ${method}: ${j.description ?? res.status}`, j.parameters?.retry_after);
  return j.result as T;
}

/** Makes a one-time link that opens the bot. Pressing Start there connects this person. */
export async function connectLink(userId: number): Promise<string> {
  await call("setWebhook", { url: `${SITE}/api/telegram`, secret_token: webhookSecret(), allowed_updates: ["message"] });
  const bot = await call<{ username: string }>("getMe");
  const code = randomBytes(24).toString("base64url");
  const data = { codeHash: hash(code), codeExpires: new Date(Date.now() + CODE_MINUTES * 60_000) };
  await db.telegramLink.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return `https://t.me/${bot.username}?start=${code}`;
}

export async function disconnectTelegram(userId: number) {
  const gone = await db.telegramLink.deleteMany({ where: { userId } });
  if (gone.count) await audit(userId, "telegram.disconnected", "user", userId);
}

/** What the bot does with a message: "/start <code>" connects, "/stop" disconnects. Returns the reply. */
export async function handleMessage(chatId: string, isPrivate: boolean, text: string): Promise<string | null> {
  if (!isPrivate) return null; // never post office alerts into a group
  const [cmd, code] = text.trim().split(/\s+/);
  if (cmd === "/stop") {
    const l = await db.telegramLink.findUnique({ where: { chatId } });
    if (l) await disconnectTelegram(l.userId);
    return "Alerts are off. Turn them on again in CasaVilla under Profile.";
  }
  if (cmd === "/start" && code) {
    const l = await db.telegramLink.findUnique({ where: { codeHash: hash(code) }, include: { user: { select: { id: true, name: true, role: true, superAdmin: true, status: true } } } });
    if (!l || !l.codeExpires || l.codeExpires < new Date() || !telegramFor(l.user))
      return "That link has expired. Open CasaVilla, go to Profile, and tap Connect Telegram again.";
    // One Telegram account belongs to one person, and a code works once.
    const used = await db.$transaction(async (tx) => {
      await tx.telegramLink.updateMany({ where: { chatId, userId: { not: l.userId } }, data: { chatId: null, connectedAt: null } });
      return tx.telegramLink.updateMany({ where: { userId: l.userId, codeHash: hash(code) }, data: { chatId, codeHash: null, codeExpires: null, connectedAt: new Date() } });
    });
    if (!used.count) return "That link was already used. Tap Connect Telegram in CasaVilla again.";
    await audit(l.userId, "telegram.connected", "user", l.userId);
    await db.notification.create({ data: { userId: l.userId, message: "Telegram is connected. Important alerts will reach you there too. If this wasn't you, disconnect it in Profile.", link: "/profile" } });
    return `Hello ${l.user.name.split(" ")[0]}, you're connected. ${l.user.role === "provider" ? "New bookings, orders and job updates" : "Important CasaVilla alerts"} will arrive here. Send /stop to turn them off.`;
  }
  return "This bot only sends CasaVilla alerts. To connect, open CasaVilla and go to Profile.";
}

export const reply = (chatId: string, text: string) => call("sendMessage", { chat_id: chatId, text });

/** Sends an alert to one person, if they may have Telegram alerts and have connected. Never throws. */
export async function sendTelegram(userId: number, message: string, path?: string | null): Promise<boolean> {
  if (!telegramConfigured()) return false;
  try {
    const l = await db.telegramLink.findFirst({ where: { userId, chatId: { not: null }, user: ALLOWED } });
    if (!l?.chatId) return false;
    const body = {
      chat_id: l.chatId, text: maskContacts(message).slice(0, 1000), link_preview_options: { is_disabled: true },
      // Telegram refuses buttons to addresses that aren't https (a computer used for development).
      ...(path && SITE.startsWith("https://") ? { reply_markup: { inline_keyboard: [[{ text: "Open in CasaVilla", url: `${SITE}${path}` }]] } } : {}),
    };
    for (let tries = 0; ; tries++) {
      try { await call("sendMessage", body); return true; }
      catch (e) {
        const x = e as TelegramError;
        // 403: they blocked the bot. Forget the connection, so Profile shows it is off.
        if (x.code === 403) { await db.telegramLink.deleteMany({ where: { userId, chatId: l.chatId } }); return false; }
        const passing = x.code === 0 || x.code === 429 || x.code >= 500;
        if (!passing || tries >= 2) throw e;
        await new Promise((r) => setTimeout(r, Math.min(x.retryAfter ?? 2 * (tries + 1), 30) * 1000));
      }
    }
  } catch (e) {
    console.error("telegram", userId, (e as Error).message);
    return false;
  }
}
