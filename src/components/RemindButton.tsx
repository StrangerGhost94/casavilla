"use client";
import { MessageCircle } from "lucide-react";
import { noteReminder } from "@/app/manager/actions";

/** Opens WhatsApp with the reminder already written, and notes who sent it so nobody reminds the same tenant twice. */
export function RemindButton({ leaseId, href, name, small = false }: { leaseId: number; href: string; name: string; small?: boolean }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" onClick={() => { void noteReminder(leaseId).catch(() => {}); }}
      aria-label={`Remind ${name} on WhatsApp`} className={small ? "btn-outline btn-sm h-11 w-11 shrink-0 px-0" : "btn-outline"}>
      <MessageCircle className="h-4 w-4 text-[#128C7E]" />{!small && " Remind on WhatsApp"}
    </a>
  );
}
