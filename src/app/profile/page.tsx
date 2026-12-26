import { BadgeCheck, BellRing, Send, Clock, KeyRound, MonitorSmartphone, LogIn, LogOut, MapPin, MessageCircle, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { grouped, menuFor, roleLabel } from "@/lib/nav";
import { changePassword, logout, saveMessagePrefs, signOutOthers } from "@/app/actions";
import { db } from "@/db";
import { telegramConfigured, telegramFor } from "@/lib/telegram";
import { connectTelegram, stopTelegram } from "@/app/telegram-actions";
import { PushToggle } from "@/components/PushToggle";
import { SettingRow } from "@/components/Back";
import { ThemeChoice } from "@/components/ThemeChoice";
import { pushPublicKey } from "@/lib/push";
import { GoogleButton, PhoneCheck } from "@/components/AuthForms";
import { disconnectGoogle } from "@/app/account-actions";
import { turnOffAuthenticator } from "@/app/authenticator-actions";
import { AuthenticatorSetup } from "@/components/Authenticator";
import { authenticatorOn } from "@/lib/totp";
import { googleOn } from "@/lib/google";
import { messagingConfigured, otpMode } from "@/lib/messaging";
import { PortalShell } from "@/components/PortalShell";
import { NavIcon } from "@/components/NavLinks";
import { Avatar, ListRow } from "@/components/ui";
import { Submit } from "@/components/client";
import { LocationPicker } from "@/components/LocationPicker";
import { setMyLocation } from "@/app/place-actions";
import { crumbText, trailFor } from "@/lib/geo";
import { CONTACT } from "@/lib/social";

export const metadata = { title: "Profile" };

export default async function Profile() {
  const u = await requireUser();
  const reviewed = u.role === "landlord" || u.role === "provider" || u.role === "agent";
  const items = menuFor(u).slice(1);
  const canTelegram = telegramFor(u) && telegramConfigured();
  const telegramOn = canTelegram && !!(await db.telegramLink.findUnique({ where: { userId: u.id }, select: { chatId: true } }))?.chatId;
  const appOn = u.role === "manager" && (await authenticatorOn(u.id));
  const myPlace = await trailFor(u.locationId);
  return (
    <PortalShell user={u}>
      <div className="mx-auto max-w-xl">
        <div className="card flex items-center gap-4">
          <Avatar name={u.name} className="h-16 w-16 text-xl ring-4 ring-gold-100" />
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold text-brand-950">{u.businessName || u.name}</div>
            {reviewed && u.status === "active" && <span className="pill mt-1 bg-brand-50 text-brand-700"><BadgeCheck className="h-3.5 w-3.5" /> Verified by CasaVilla</span>}
            {u.status === "pending" && <span className="pill mt-1 bg-gold-50 text-gold-700"><Clock className="h-3.5 w-3.5" /> Awaiting approval</span>}
            <div className="mt-1 text-xs text-stone-500">{roleLabel(u)} · {u.phone}</div>
            <div className="truncate text-xs text-stone-500">{u.email}</div>
          </div>
        </div>

        <section className="mt-4">
          <h2 className="mb-1.5 px-1 text-[12px] font-semibold uppercase tracking-[0.16em] text-stone-500">Settings</h2>
        <div className="card divide-y divide-stone-100 overflow-hidden p-0">
          {u.role !== "manager" && (
            // Same row style as the menu below; the picker only opens when tapped.
            <SettingRow id="area" icon={<MapPin className="h-[18px] w-[18px]" />} title={u.role === "provider" ? "Where your business is based" : "Where you live"}
              detail={myPlace.length > 1 ? myPlace.filter((c) => !["country", "region"].includes(c.level)).reverse().slice(0, 3).map((c) => c.name).join(", ") || crumbText(myPlace, true) : "Not set — tap to choose"}>
              <form action={setMyLocation} className="space-y-2 border-t border-stone-100 px-4 pb-4 pt-3">
                <LocationPicker initial={myPlace} label="" hint="Used for nearby homes, services and reports. Pick as far down as you like." />
                <Submit className="btn-primary btn-sm">Save area</Submit>
              </form>
            </SettingRow>
          )}
          <div className="px-4 py-3 empty:hidden"><PushToggle publicKey={pushPublicKey()} /></div>
          {canTelegram && (
            <SettingRow id="telegram" icon={<Send className="h-[18px] w-[18px]" />} title="Telegram alerts"
              detail={telegramOn ? "Connected" : "Not connected"}>
              <div className="space-y-3 border-t border-stone-100 px-4 pb-4 pt-3">
                <p className="text-sm text-stone-600">{u.role === "provider" ? "Get new bookings, shop orders and job updates on Telegram as they happen. Phone numbers and emails are left out." : u.superAdmin ? "Get every CasaVilla notification on Telegram, new things to do within minutes, and a summary with your to-do list every morning at 7. Urgent ones make a sound; the rest arrive quietly. Phone numbers and emails are left out." : "Get new things to do on Telegram within minutes, including what is waiting for a super admin so you can remind them, plus urgent updates and your to-do list every morning at 7. Phone numbers and emails are left out."}</p>
                {telegramOn ? (
                  <form action={stopTelegram}><Submit className="btn-outline btn-sm text-maroon-600">Disconnect</Submit></form>
                ) : (
                  <form action={connectTelegram} className="space-y-2">
                    <Submit className="btn-primary btn-sm">Connect Telegram</Submit>
                    <p className="text-xs text-stone-500">Telegram opens. Press Start there, then come back.</p>
                  </form>
                )}
              </div>
            </SettingRow>
          )}
          <ThemeChoice />
          {(messagingConfigured() || u.role === "tenant") && <SettingRow id="messages" icon={<BellRing className="h-[18px] w-[18px]" />} title="Reminders" iconClass="bg-[#25D366]/10 text-[#128C7E]"
              detail={<>{u.messageOptIn ? "On" : "Off"}{!messagingConfigured() ? "" : u.phoneVerifiedAt ? " · number confirmed" : " · number not confirmed"}</>}>
            <div className="space-y-4 border-t border-stone-100 px-4 pb-4 pt-3">
              <form action={saveMessagePrefs} className="space-y-3">
                <label className="flex items-start gap-2.5 text-sm text-stone-700">
                  <input type="checkbox" name="messageOptIn" defaultChecked={u.messageOptIn} className="mt-0.5 h-4 w-4 accent-brand-700" />
                  <span>{messagingConfigured() ? "Send me reminders and updates by email, WhatsApp or SMS" : "Email me when rent is due or late"}<span className="block text-xs text-stone-500">{messagingConfigured() ? `To ${u.phone}${u.email ? ` and ${u.email}` : ""}` : `To ${u.email}`}. Codes for signing in are always sent.</span></span>
                </label>
                {u.role === "landlord" && (
                  <label className="flex items-start gap-2.5 text-sm text-stone-700">
                    <input type="checkbox" name="remindTenants" defaultChecked={u.remindTenants} className="mt-0.5 h-4 w-4 accent-brand-700" />
                    <span>Remind my tenants automatically<span className="block text-xs text-stone-500">3 days before rent is due, on the day, then 3 and 7 days late — with a link to pay.</span></span>
                  </label>
                )}
                <Submit className="btn-primary btn-sm">Save</Submit>
              </form>
              {messagingConfigured() && !u.phoneVerifiedAt && otpMode() !== "off" && <div className="border-t border-stone-100 pt-3"><PhoneCheck /></div>}
            </div>
          </SettingRow>}
        </div>
        </section>

        {/* The full menu, in the same groups as the computer sidebar */}
        {/* The first block has no heading in the menu itself (tenants, providers), so name it here. */}
        {grouped(items).map((g, gi) => ({ ...g, title: g.title ?? (gi === 0 ? (u.role === "tenant" ? "My home" : u.role === "provider" ? "My business" : "Menu") : undefined) })).map((g, gi) => (
          <section key={g.title ?? gi} className="mt-4">
            {g.title && <h2 className="mb-1.5 px-1 text-[12px] font-semibold uppercase tracking-[0.16em] text-stone-500">{g.title}</h2>}
            <div className="card divide-y divide-stone-100 p-0">
              {g.items.map((i) => (
                <ListRow key={i.href} href={i.href} title={i.label}
                  icon={<span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><NavIcon name={i.icon} className="h-[18px] w-[18px]" /></span>} />
              ))}
            </div>
          </section>
        ))}

        <section className="mt-4">
          <h2 className="mb-1.5 px-1 text-[12px] font-semibold uppercase tracking-[0.16em] text-stone-500">Help</h2>
        <div className="card p-0">
          <ListRow href={CONTACT.whatsapp} title="Contact CasaVilla" detail="WhatsApp +256 776 593 482"
            icon={<span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-50 text-gold-600"><MessageCircle className="h-[18px] w-[18px]" /></span>} />
        </div>
        </section>

        <section className="mt-4">
          <h2 className="mb-1.5 px-1 text-[12px] font-semibold uppercase tracking-[0.16em] text-stone-500">Account</h2>
        <div className="card divide-y divide-stone-100 p-0">
        <SettingRow id="password" icon={<KeyRound className="h-[18px] w-[18px]" />} title="Change password">
          <form action={changePassword} className="space-y-2 border-t border-stone-100 px-4 pb-4 pt-3">
            <input name="current" type="password" autoComplete="current-password" required placeholder="Current password" aria-label="Current password" className="input" />
            <input name="next" type="password" autoComplete="new-password" required minLength={8} placeholder="New password (at least 8 characters)" aria-label="New password" className="input" />
            <p className="text-xs text-stone-500">Your other devices will be signed out.</p>
            <Submit className="btn-primary btn-sm">Change password</Submit>
          </form>
        </SettingRow>
        {u.role === "manager" && (
          <SettingRow id="authenticator" icon={<ShieldCheck className="h-[18px] w-[18px]" />} title="Authenticator app" detail={appOn ? "On" : "Off (optional)"}>
            {appOn ? (
              <form action={turnOffAuthenticator} className="space-y-2 border-t border-stone-100 px-4 pb-4 pt-3">
                <p className="text-sm text-stone-600">You type a code from the app each time you sign in. New phone? Turn it off here, then set it up again.</p>
                <input name="password" type="password" autoComplete="current-password" required placeholder="Your CasaVilla password" aria-label="Your CasaVilla password" className="input" />
                <input name="code" required autoComplete="one-time-code" maxLength={20} placeholder="Code from the app, or a backup code" aria-label="Code from the app, or a backup code" className="input" />
                <Submit className="btn-outline btn-sm text-maroon-600">Turn it off</Submit>
              </form>
            ) : <AuthenticatorSetup />}
          </SettingRow>
        )}
        {googleOn() && u.role !== "manager" && (
          <SettingRow id="google" icon={<LogIn className="h-[18px] w-[18px]" />} title="Sign in with Google" detail={u.googleId ? "Connected" : "Not connected"}>
            <div className="space-y-3 border-t border-stone-100 px-4 pb-4 pt-3">
              {u.googleId ? (
                <form action={disconnectGoogle} className="space-y-2">
                  <p className="text-sm text-stone-600">One tap opens this account. To stop that, enter your CasaVilla password. Never set one? <Link href="/forgot" className="font-semibold text-brand-700 underline">Set it first</Link>.</p>
                  <input name="password" type="password" autoComplete="current-password" required placeholder="CasaVilla password" aria-label="CasaVilla password" className="input" />
                  <Submit className="btn-outline btn-sm text-maroon-600">Disconnect Google</Submit>
                </form>
              ) : (
                <>
                  <p className="text-sm text-stone-600">Sign in with one tap instead of a password. It can be a Google account with a different email.</p>
                  <GoogleButton connect />
                </>
              )}
            </div>
          </SettingRow>
        )}
        <SettingRow id="devices" icon={<MonitorSmartphone className="h-[18px] w-[18px]" />} title="Sign out other devices">
          <form action={signOutOthers} className="space-y-2 border-t border-stone-100 px-4 pb-4 pt-3">
            <p className="text-sm text-stone-600">Lost a phone, or signed in on someone else&apos;s? Every device except this one will have to sign in again.</p>
            <Submit className="btn-primary btn-sm">Sign out other devices</Submit>
          </form>
        </SettingRow>
          <ListRow href="/delete-account" title="Delete my account" detail="Erase your details and close the account"
            icon={<span className="flex h-9 w-9 items-center justify-center rounded-xl bg-maroon-50 text-maroon-600"><Trash2 className="h-[18px] w-[18px]" /></span>} />
        </div>
        </section>

        <form action={logout} className="mt-5">
          <button className="btn w-full border border-maroon-100 bg-white py-3 text-maroon-600 hover:bg-maroon-50">
            <LogOut className="h-4 w-4" /> Log out
          </button>
        </form>
      </div>
    </PortalShell>
  );
}
