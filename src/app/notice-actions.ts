"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { NOTICE_MAX, sendNotice } from "@/lib/building-notices";
import { fail } from "@/lib/flash";
import { id, reqText } from "@/lib/validate";

/** The office sends one message to every tenant in a building. */
export async function sendBuildingNotice(fd: FormData) {
  const u = await requireUser("manager");
  const message = await reqText(fd, "message", "the message", { min: 5, max: NOTICE_MAX });
  const formKey = String(fd.get("formKey") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(formKey)) return fail("Please open the page again and retry");
  const r = await sendNotice({ propertyId: id(fd, "propertyId"), message, email: fd.get("email") === "on", formKey, byId: u.id });
  if ("error" in r) return fail(r.error!);
  revalidatePath("/", "layout");
  redirect("/manager/notices?sent=1");
}
