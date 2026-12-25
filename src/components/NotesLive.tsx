"use client";
import { createContext, useContext } from "react";
import { CheckCheck, Trash2 } from "lucide-react";
import { clearReadNotifications, markAllRead } from "@/app/actions";
import { useInstant } from "./Optimistic";

/** The list of notifications, changing the moment "Mark all read" or "Clear read" is tapped. */
type Counts = { unread: number; read: number; allRead: boolean; cleared: boolean };
const Notes = createContext<(Counts & { act: (what: "read" | "clear") => void }) | null>(null);

export function NotesLive({ unread, read = 0, children }: { unread: number; read?: number; children: React.ReactNode }) {
  const { now, run } = useInstant<Counts, "read" | "clear">({ unread, read, allRead: false, cleared: false }, (s, what) =>
    what === "read" ? { ...s, allRead: true, unread: 0, read: s.read + s.unread } : { ...s, cleared: true, read: 0 });
  const act = (what: "read" | "clear") => {
    if (what === "read") window.dispatchEvent(new CustomEvent("cv-unread", { detail: 0 })); // the red number on the bell
    run(what, what === "read" ? markAllRead : clearReadNotifications);
  };
  return <Notes.Provider value={{ ...now, act }}>{children}</Notes.Provider>;
}

export function MarkAllRead({ className, icon = "h-4 w-4" }: { className: string; icon?: string }) {
  const s = useContext(Notes)!;
  return s.unread > 0 ? <button type="button" onClick={() => s.act("read")} className={className}><CheckCheck className={icon} /> Mark all read</button> : null;
}
export function ClearRead({ className }: { className: string }) {
  const s = useContext(Notes)!;
  return s.read > 0 ? <button type="button" onClick={() => { if (confirm(`Delete ${s.read} read notification${s.read === 1 ? "" : "s"}? Unread ones stay.`)) s.act("clear"); }} className={className}><Trash2 className="h-4 w-4" /> Clear read</button> : null;
}
/** The number of unread ones inside a sentence or label, or `none` when there are none left. */
export function UnreadLabel({ before = "", after = "", none = "", className }: { before?: string; after?: string; none?: string; className?: string }) {
  const { unread } = useContext(Notes)!;
  const text = unread ? `${before}${unread}${after}` : none;
  return text ? <span className={className}>{text}</span> : null;
}

/** One notification: unread dot, message and how long ago. Opening it marks it read. */
export function NoteRow({ n, actions }: { n: { id: number; message: string; read: boolean; ago: string }; actions?: React.ReactNode }) {
  const s = useContext(Notes)!;
  // Read before the tap: "Clear read" never touches one that was still unread on the screen.
  if (s.cleared && n.read) return null;
  const read = n.read || s.allRead;
  return (
    <div className={`flex items-start gap-3 px-4 py-3 ${read ? "" : "bg-brand-50/40"}`}>
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${read ? "bg-transparent" : "bg-brand-600"}`} aria-hidden />
      {/* A plain link: the route marks it read, so it must not be prefetched. */}
      <a href={`/notifications/${n.id}`} className="min-w-0 flex-1">
        <span className={`block text-sm ${read ? "text-stone-600" : "font-medium text-stone-900"}`}>{n.message}</span>
        <span className="mt-0.5 block text-[12px] text-stone-400">{n.ago}{read ? "" : " · new"}</span>
      </a>
      {actions}
    </div>
  );
}
