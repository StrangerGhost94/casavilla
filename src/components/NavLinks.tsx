"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft, Briefcase, Building2, ClipboardList, FileText, Home, Package, Plus, Search, ShoppingBag, Sparkles,
  CalendarDays, MapPinned, ShieldCheck, Store, User, Users, Wallet, Wrench, BarChart3, ClipboardCheck, Zap, UserCog, Receipt, ReceiptText, MessageCircle, Tag, KeyRound, Banknote, Landmark, Heart, CalendarCheck, HardHat, History, MoreHorizontal, ChevronDown, type LucideIcon } from "lucide-react";
import type { NavItem, Tabs } from "@/lib/nav";
import { grouped } from "@/lib/nav";

const icons: Record<string, LucideIcon> = {
  home: Home, wallet: Wallet, wrench: Wrench, file: FileText, clipboard: ClipboardList, search: Search, sparkles: Sparkles,
  bag: ShoppingBag, building: Building2, users: Users, briefcase: Briefcase, package: Package, store: Store, user: User, plus: Plus, shield: ShieldCheck, history: History, map: MapPinned, calendar: CalendarDays,
  chart: BarChart3, clipboardCheck: ClipboardCheck, zap: Zap, userCog: UserCog, receipt: Receipt, receiptText: ReceiptText, banknote: Banknote, landmark: Landmark, message: MessageCircle, tag: Tag, key: KeyRound, heart: Heart, viewing: CalendarCheck, hardHat: HardHat,
};
export function NavIcon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const I = icons[name] ?? Home;
  return <I className={className} />;
}

function isActive(path: string, href: string, all: string[]) {
  if (path === href) return true;
  if (href.split("/").length <= 2) return false; // role roots and "/" only match exactly
  if (!path.startsWith(href + "/")) return false;
  // prefer the most specific matching item
  return !all.some((h) => h !== href && h.startsWith(href + "/") && (path === h || path.startsWith(h + "/")));
}

/** Desktop sidebar links (dark green background). `counts` puts a "needs doing" badge on a link, keyed by href. */
export function NavLinks({ items, counts = {} }: { items: NavItem[]; counts?: Record<string, number> }) {
  const path = usePathname();
  const hrefs = items.map((i) => i.href);
  return (
    <>
    <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3 [scrollbar-width:none]">
      {grouped(items).filter((g) => g.title !== "System").map((g, gi) => {
        const links = g.items.map((i) => {
            const active = isActive(path, i.href, hrefs);
            return (
              <Link key={i.href} href={i.href}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${active ? "bg-white/10 text-white" : "text-white/65 hover:bg-white/5 hover:text-white"}`}>
                <NavIcon name={i.icon} className={`h-[18px] w-[18px] ${active ? "text-gold-300" : ""}`} />
                <span className="min-w-0 flex-1 truncate">{i.label}</span>
                {counts[i.href] ? <span className="rounded-full bg-gold-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-brand-950">{counts[i.href] > 99 ? "99+" : counts[i.href]}</span> : null}
              </Link>
            );
          });
        // "More": pages used now and then, folded away unless one of them is open or needs doing.
        if (g.title === "More") {
          const waiting = g.items.reduce((n, i) => n + (counts[i.href] ?? 0), 0);
          const here = g.items.some((i) => isActive(path, i.href, hrefs));
          return (
            <details key="more" open={here} className="group/more pt-3">
              <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-white/65 hover:bg-white/5 hover:text-white">
                <MoreHorizontal className="h-[18px] w-[18px]" /><span className="flex-1">More</span>
                {waiting > 0 && <span className="rounded-full bg-gold-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-brand-950">{waiting > 99 ? "99+" : waiting}</span>}
                <ChevronDown className="h-4 w-4 transition group-open/more:rotate-180" />
              </summary>
              <div className="space-y-0.5 pt-0.5">{links}</div>
            </details>
          );
        }
        return (
          <div key={g.title ?? gi} className={g.title ? "pt-3" : ""}>
            {g.title && <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">{g.title}</div>}
            {links}
          </div>
        );
      })}
    </nav>
    {/* System pages stay pinned at the bottom, above the account, so they never scroll out of reach. */}
    {grouped(items).filter((g) => g.title === "System").map((g) => (
      <div key="system" className="shrink-0 space-y-0.5 border-t border-white/10 px-3 py-2">
        {g.items.map((i) => {
          const active = isActive(path, i.href, hrefs);
          return (
            <Link key={i.href} href={i.href} className={`flex items-center gap-3 rounded-xl px-3 py-1.5 text-[13px] font-medium transition ${active ? "bg-white/10 text-white" : "text-white/55 hover:bg-white/5 hover:text-white"}`}>
              <NavIcon name={i.icon} className={`h-4 w-4 ${active ? "text-gold-300" : ""}`} />
              <span className="min-w-0 flex-1 truncate">{i.label}</span>
            </Link>
          );
        })}
      </div>
    ))}
    </>
  );
}

/** Phone bottom tab bar with the raised green "+" button in the middle. */
export function BottomNav({ tabs }: { tabs: Tabs }) {
  const path = usePathname();
  const all = [...tabs.left, ...tabs.right].map((t) => t.href);
  const Tab = ({ t }: { t: NavItem }) => {
    const active = isActive(path, t.href, all);
    return (
      <Link href={t.href} className={`flex flex-1 flex-col items-center gap-1 py-2 text-[10px] font-medium ${active ? "text-brand-800" : "text-stone-400"}`}>
        <NavIcon name={t.icon} className="h-[22px] w-[22px]" />
        {t.label}
      </Link>
    );
  };
  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      <div className="mx-auto flex max-w-md items-end px-2">
        {tabs.left.map((t) => <Tab key={t.href} t={t} />)}
        <div className="flex flex-1 justify-center">
          <Link href={tabs.action.href} aria-label={tabs.action.label}
            className="-mt-6 mb-1.5 flex h-14 w-14 items-center justify-center rounded-full bg-brand-800 text-white shadow-float ring-4 ring-white transition hover:bg-brand-900">
            <Plus className="h-6 w-6" />
          </Link>
        </div>
        {tabs.right.map((t) => <Tab key={t.href} t={t} />)}
      </div>
    </nav>
  );
}

const titleOverrides: [RegExp, string][] = [
  [/^\/tenant\/pay\//, "Rent Payment"],
  [/^\/tenant\/requests\/new/, "Report Maintenance"],
  [/\/properties\/new$/, "Add Property"],
  [/^\/profile/, "Profile"],
  [/^\/notifications/, "Notifications"],
  [/^\/saved/, "Saved"],
];

/** Where the header back arrow leads from a given screen. */
export function parentOf(path: string, root: string) {
  if (path.startsWith("/tenant/pay/")) return "/tenant/rent";
  if (path === "/profile" || path.startsWith("/receipts/")) return root;
  const segs = path.split("/").filter(Boolean);
  return segs.length > 2 ? "/" + segs.slice(0, -1).join("/") : root;
}

/** Left side of the green phone header: greeting on the home screen, back arrow + title elsewhere. */
export function MobileTitle({ root, items, greeting, name, avatar }: { root: string; items: NavItem[]; greeting: string; name: string; avatar: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  if (path === root) {
    return (
      <Link href="/profile" title="My profile" className="-m-1 flex min-w-0 items-center gap-3 rounded-full p-1 pr-3 active:bg-white/10">
        {avatar}
        <h1 className="min-w-0">
          <span className="block text-xs font-normal text-white/70">{greeting},</span>
          <span className="block truncate text-lg font-semibold leading-tight">{name}</span>
        </h1>
      </Link>
    );
  }
  const hrefs = items.map((i) => i.href);
  const title = titleOverrides.find(([re]) => re.test(path))?.[1]
    ?? items.find((i) => isActive(path, i.href, hrefs))?.label
    ?? "CasaVilla";
  return (
    <div className="flex min-w-0 items-center gap-2">
      <button type="button" aria-label="Back" onClick={() => {
          // "New …" forms go back to wherever you came from; everything else goes to its parent screen,
          // so the arrow never returns you to a form you just sent.
          if (path.endsWith("/new") && window.history.length > 1) router.back();
          else router.push(parentOf(path, root));
        }}
        className="-ml-1.5 rounded-full p-1.5 hover:bg-white/10">
        <ArrowLeft className="h-5 w-5" />
      </button>
      <h1 className="truncate text-lg font-semibold">{title}</h1>
    </div>
  );
}
