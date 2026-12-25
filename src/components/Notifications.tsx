import Link from "next/link";
import { Bell, BellOff } from "lucide-react";
import { db, type User } from "@/db";
import { timeAgo } from "@/lib/format";
import { AutoCloseDetails } from "./client";
import { MarkAllRead, NoteRow, NotesLive, UnreadLabel } from "./NotesLive";
import { UnreadCount } from "./Unread";

/** The bell in the header: unread count, the latest few, mark all read, and a way to see them all. */
export async function NotificationBell({ user, tone }: { user: User; tone: "light" | "dark" }) {
  const [notes, unread] = await Promise.all([
    db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 6 }),
    db.notification.count({ where: { userId: user.id, read: false } }),
  ]);
  return (
    <AutoCloseDetails className="relative">
      <summary aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className={`relative flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full ${tone === "light" ? "text-white hover:bg-white/10" : "text-brand-900 hover:bg-stone-100"}`}>
        <Bell className="h-5 w-5" />
        <UnreadCount initial={unread} />
      </summary>
      <NotesLive unread={unread}>
      <div className="absolute right-0 z-50 mt-2 w-[22rem] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-stone-200 bg-white text-stone-800 shadow-float">
        <div className="flex items-center gap-2 border-b border-stone-100 px-4 py-3">
          <span className="flex-1 text-sm font-semibold text-brand-950">Notifications<UnreadLabel after=" new" className="ml-1.5 rounded-full bg-maroon-50 px-1.5 py-0.5 text-[11px] text-maroon-600" /></span>
          <MarkAllRead className="flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline" icon="h-3.5 w-3.5" />
        </div>
        {notes.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-stone-100 text-stone-400"><BellOff className="h-5 w-5" /></span>
            <div className="text-sm font-semibold text-stone-700">You&apos;re all caught up</div>
            <div className="text-xs text-stone-500">Payments, repairs and messages will show up here.</div>
          </div>
        ) : (
          <div className="max-h-[60vh] divide-y divide-stone-100 overflow-y-auto">
            {notes.map((n) => <NoteRow key={n.id} n={{ id: n.id, message: n.message, read: n.read, ago: timeAgo(n.createdAt) }} />)}
          </div>
        )}
        <Link href="/notifications" className="block border-t border-stone-100 px-4 py-2.5 text-center text-xs font-semibold text-brand-700 hover:bg-stone-50">See all notifications</Link>
      </div>
      </NotesLive>
    </AutoCloseDetails>
  );
}
