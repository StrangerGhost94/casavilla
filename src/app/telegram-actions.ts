"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { fail } from "@/lib/flash";
import { connectLink, disconnectTelegram, telegramConfigured, telegramFor } from "@/lib/telegram";

export async function connectTelegram() {
  const me = await requireUser();
  if (!telegramFor(me)) return fail("Telegram alerts are for approved providers and the CasaVilla office");
  if (!telegramConfigured()) return fail("Telegram isn't set up yet");
  const link = await connectLink(me.id).catch((e) => { console.error("telegram connect", (e as Error).message); return null; });
  if (!link) return fail("Telegram didn't answer. Check the bot token, then try again");
  redirect(link);
}

export async function stopTelegram() {
  const me = await requireUser();
  await disconnectTelegram(me.id);
  revalidatePath("/profile");
}
