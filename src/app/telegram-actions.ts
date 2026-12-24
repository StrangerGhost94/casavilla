"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth";
import { fail } from "@/lib/flash";
import { connectLink, disconnectTelegram, sendTelegram, telegramConfigured } from "@/lib/telegram";

export async function connectTelegram() {
  const me = await requireSuperAdmin();
  if (!telegramConfigured()) return fail("Telegram isn't set up yet");
  const link = await connectLink(me.id).catch((e) => { console.error("telegram connect", (e as Error).message); return null; });
  if (!link) return fail("Telegram didn't answer. Check the bot token, then try again");
  redirect(link);
}

export async function testTelegram() {
  const me = await requireSuperAdmin();
  if (!(await sendTelegram(me.id, "Test alert from CasaVilla. Everything is working.", "/profile"))) return fail("The test couldn't be sent. Connect Telegram again");
  redirect("/profile?ok=sent");
}

export async function stopTelegram() {
  const me = await requireSuperAdmin();
  await disconnectTelegram(me.id);
  revalidatePath("/profile");
}
