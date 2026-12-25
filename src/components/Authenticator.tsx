"use client";
import { startTransition, useActionState, useState } from "react";
import { setUpAuthenticator } from "@/app/authenticator-actions";

/** Turning on an authenticator app: password → scan → code → backup codes. */
export function AuthenticatorSetup() {
  const [s, action, pending] = useActionState(setUpAuthenticator, undefined);
  const [copied, setCopied] = useState("");
  const copy = (what: string, text: string) => navigator.clipboard?.writeText(text).then(() => setCopied(what)).catch(() => {});
  if (s?.codes) return (
    <div className="space-y-3 border-t border-stone-100 px-4 pb-4 pt-3 text-sm">
      <p className="font-semibold text-brand-900">It&apos;s on. Next time you sign in, we&apos;ll ask for a code from the app.</p>
      <p className="text-stone-600">Write down these backup codes and keep them somewhere safe, not on this phone. Each opens your account once if you lose the phone. <b>They won&apos;t be shown again.</b></p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl bg-stone-50 p-3 text-center font-mono text-[13px]" data-codes>{s.codes.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="flex gap-2">
        <button type="button" onClick={() => copy("codes", s.codes!.join("\n"))} className="btn-outline btn-sm">{copied === "codes" ? "Copied" : "Copy codes"}</button>
        <button type="button" onClick={() => location.assign("/profile")} className="btn-primary btn-sm">I&apos;ve saved them</button>
      </div>
    </div>
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)); }} className="space-y-3 border-t border-stone-100 px-4 pb-4 pt-3 text-sm">
      {!s?.qr ? (
        <>
          <p className="text-stone-600">Optional. When you sign in you&apos;ll also type a code from an app such as Google Authenticator, so a stolen password isn&apos;t enough. Install the app first.</p>
          <input key="password" name="password" type="password" autoComplete="current-password" required placeholder="Your CasaVilla password" aria-label="Your CasaVilla password" className="input" />
        </>
      ) : (
        <>
          <p className="text-stone-600"><b>1.</b> On this phone, <a href={s.uri} className="font-semibold text-brand-700 underline">open it in your authenticator app</a>. On a computer, scan this with the app:</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={s.qr} alt="Square to scan with your authenticator app" width={180} height={180} className="mx-auto rounded-xl bg-white p-1" />
          <p className="text-xs text-stone-500">Or type this key into the app: <span className="break-all font-mono" data-key>{s.typed}</span> <button type="button" onClick={() => copy("key", s.typed!)} className="font-semibold text-brand-700">{copied === "key" ? "Copied" : "Copy"}</button></p>
          <p className="text-stone-600"><b>2.</b> Type the 6-digit code the app shows:</p>
          <input key="code" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} placeholder="••••••" aria-label="Code from the app" className="input font-mono text-lg tracking-[0.4em]" />
        </>
      )}
      {s?.error && <div role="alert" className="rounded-xl bg-maroon-50 p-3 text-maroon-600">{s.error}</div>}
      <button className="btn-primary btn-sm" disabled={pending}>{pending ? "Please wait…" : s?.qr ? "Turn it on" : "Set it up"}</button>
    </form>
  );
}
