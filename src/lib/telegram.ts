import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/db";
import { audit } from "./audit";
import { SITE } from "./seo";

/**
 * Alerts on Telegram, for the office and approved service providers who connect their own account from Profile. Free.
 * Super admins get every notification they have in the app; office staff the urgent ones; providers their bookings,
 * orders and jobs. The whole office also gets new to-dos (lib/todo-alerts.ts) and a morning summary (lib/morning.ts).
 * Needs one Railway variable: TELEGRAM_BOT_TOKEN, from @BotFather (see docs/MESSAGING.md). Without it nothing shows
 * and nothing is sent. Telegram is another company, so phone numbers and emails are taken out of every message, and
 * nothing can be approved from Telegram: the button opens CasaVilla, where the person signs with their password.
 */
export const telegramConfigured = () => !!process.env.TELEGRAM_BOT_TOKEN;

/** Who can have Telegram alerts. */
export const telegramFor = (u: { role: string; status: string }) => u.status === "active" && (u.role === "provider" || u.role === "manager");
const ALLOWED: Prisma.UserWhereInput = { status: "active", role: { in: ["provider", "manager"] } };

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
      return tx.telegramLink.updateMany({ where: { userId: l.userId, codeHash: hash(code) }, data: { chatId, codeHash: null, codeExpires: null, connectedAt: new Date(), todoSeen: Prisma.DbNull } });
    });
    if (!used.count) return "That link was already used. Tap Connect Telegram in CasaVilla again.";
    await audit(l.userId, "telegram.connected", "user", l.userId);
    await db.notification.create({ data: { userId: l.userId, message: "Telegram is connected. Your alerts will reach you there too. If this wasn't you, disconnect it in Profile.", link: "/profile" } });
    return `Hello ${l.user.name.split(" ")[0]}, you're connected. ${l.user.role === "provider" ? "New bookings, orders and job updates" : l.user.superAdmin ? "Every CasaVilla update, and new things to do," : "New things to do and urgent updates"} will arrive here. Send /stop to turn them off.`;
  }
  return "This bot only sends CasaVilla alerts. To connect, open CasaVilla and go to Profile.";
}

export const reply = (chatId: string, text: string) => call("sendMessage", { chat_id: chatId, text });

/** Sends an alert to one person, if they may have Telegram alerts and have connected. Never throws. */
export async function sendTelegram(userId: number, message: string, path?: string | null, o: { silent?: boolean } = {}): Promise<boolean> {
  if (!telegramConfigured()) return false;
  try {
    const l = await db.telegramLink.findFirst({ where: { userId, chatId: { not: null }, user: ALLOWED } });
    if (!l?.chatId) return false;
    const body = {
      chat_id: l.chatId, text: maskContacts(message).slice(0, 4000), link_preview_options: { is_disabled: true },
      ...(o.silent ? { disable_notification: true } : {}),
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

type Alert = { message: string; path?: string | null; important?: boolean };
/** Telegram takes about one message a second per person, so alerts wait their turn here. */
const GATHER = 50, GAP = 1100, TOGETHER = 3, LONGEST = 3500;
const waiting = new Map<number, Alert[]>();

/** Passes on notifications just made in the app to those of these people who should also get them on Telegram. */
export async function alertTelegram(notes: (Alert & { userId: number })[]) {
  if (!telegramConfigured() || !notes.length) return;
  const links = await db.telegramLink.findMany({ where: { userId: { in: [...new Set(notes.map((n) => n.userId))] }, chatId: { not: null }, user: ALLOWED }, select: { userId: true, user: { select: { role: true, superAdmin: true } } } });
  const all = new Map(links.map((l) => [l.userId, l.user.role === "manager" && l.user.superAdmin]));
  for (const { userId, ...a } of notes) {
    if (!all.has(userId) || !(a.important || all.get(userId))) continue;
    const q = waiting.get(userId);
    if (q) q.push(a); else { waiting.set(userId, [a]); void sendWaiting(userId); }
  }
}

/** One by one while there are a few; a burst (rent day, a big import) becomes one message. Routine ones arrive without a sound. */
async function sendWaiting(userId: number) {
  const q = waiting.get(userId)!, nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await nap(GATHER);
  while (q.length) {
    if (q.length <= TOGETHER) { const a = q.shift()!; await sendTelegram(userId, a.message, a.path, { silent: !a.important }); }
    else {
      const batch = [q.shift()!];
      for (let size = batch[0].message.length; q.length && size + q[0].message.length < LONGEST; ) { size += q[0].message.length + 3; batch.push(q.shift()!); }
      await sendTelegram(userId, `${batch.length} updates\n\n${batch.map((a) => `• ${a.message}`).join("\n")}`, "/notifications", { silent: !batch.some((a) => a.important) });
    }
    if (q.length) await nap(GAP);
  }
  waiting.delete(userId);
}
