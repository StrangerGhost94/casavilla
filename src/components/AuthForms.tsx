"use client";
import { useNudge } from "@/components/client";
import { isStandalone } from "@/components/InstallApp";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Building, Check, Eye, EyeOff, Home, KeyRound, Lock, Mail, MessageCircle, Phone, ShieldCheck, User, UserRound, Wrench, Tag } from "lucide-react";
import { login, register, resetPassword, startPhoneCheck, type CodeState } from "@/app/auth-actions";

function IconInput({ icon: I, children }: { icon: typeof Mail; children: React.ReactNode }) {
  return (
    <div className="relative">
      <I className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-stone-400" />
      {children}
    </div>
  );
}

function PasswordInput({ autoComplete, minLength, placeholder = "Password" }: { autoComplete: string; minLength?: number; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <IconInput icon={Lock}>
      <input name="password" type={show ? "text" : "password"} required minLength={minLength} className="input pl-11 pr-11" placeholder={placeholder} autoComplete={autoComplete} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-stone-400 hover:text-stone-600">
        {show ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
      </button>
    </IconInput>
  );
}

/**
 * React clears a form after each action — fine for one-step forms, but the code step needs everything typed
 * before it. Submitting by hand keeps the fields (and still passes which button was pressed).
 */
const keepFields = (action: (fd: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
  startTransition(() => action(fd));
};

/**
 * Google's own colours and wording, as its rules for this button ask (cv-light keeps them in the dark theme).
 * A plain link: it leaves for Google's page. Coming back with the phone's Back button makes it ready again.
 */
export function GoogleButton({ next, role, code, connect, last, needRole }: { next?: string; role?: string; code?: string; connect?: boolean; last?: boolean; needRole?: () => void }) {
  const [going, setGoing] = useState(false);
  useEffect(() => { const back = () => setGoing(false); window.addEventListener("pageshow", back); return () => window.removeEventListener("pageshow", back); }, []);
  // In the installed app, some phones open Google in a window on top. When that is done, this page is still here: go in.
  useEffect(() => {
    if (!going || connect) return;
    let gone = false;
    const look = async () => {
      if (document.hidden || gone) return;
      const s = await fetch("/api/saved", { cache: "no-store" }).then((r) => r.json() as Promise<{ signedIn?: boolean }>).catch(() => null);
      if (gone) return;
      if (s?.signedIn) { gone = true; location.replace(next || "/app"); } else setGoing(false);
    };
    const seen = () => { if (!document.hidden) void look(); };
    let ch: BroadcastChannel | undefined;
    try { ch = new BroadcastChannel("cv-signed-in"); ch.onmessage = () => { gone = true; location.replace(next || "/app"); }; } catch { /* older phones: the check above is enough */ }
    document.addEventListener("visibilitychange", seen);
    return () => { gone = true; ch?.close(); document.removeEventListener("visibilitychange", seen); };
  }, [going, connect, next]);
  const q = new URLSearchParams({ ...(next ? { next } : {}), ...(role ? { role } : {}), ...(code ? { code } : {}), ...(connect ? { connect: "1" } : {}) }).toString();
  return (
    <div className="cv-light relative">
      {last && <LastUsed />}
      <a href={`/api/auth/google${q ? `?${q}` : ""}`} aria-busy={going}
        onClick={(e) => { if (going) return e.preventDefault(); if (needRole) { e.preventDefault(); return needRole(); } if (e.metaKey || e.ctrlKey) return; if (isStandalone()) e.currentTarget.href = `/api/auth/google?${q ? `${q}&` : ""}app=1`; setGoing(true); }}
        className="flex min-h-[3.25rem] w-full items-center justify-center gap-3 rounded-2xl border border-[#747775] bg-white px-4 text-[15px] font-medium text-[#1f1f1f] transition hover:bg-stone-50 active:scale-[0.99]">
        <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0" aria-hidden>
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        {going ? "Opening Google…" : connect ? "Connect Google" : "Continue with Google"}
      </a>
    </div>
  );
}

const LastUsed = () => <span className="absolute -top-2 right-3 z-10 rounded-full bg-[#09251b] px-2 py-0.5 text-[11px] font-semibold text-white">Last used</span>;

/** The second choice: opens the email form, so the page starts with two clear buttons instead of a wall of boxes. */
function EmailButton({ label, last, onClick }: { label: string; last?: boolean; onClick: () => void }) {
  return (
    <div className="relative">
      {last && <LastUsed />}
      <button type="button" onClick={onClick} className="btn-primary min-h-[3.25rem] w-full text-[15px]"><Mail className="h-[18px] w-[18px]" /> {label}</button>
    </div>
  );
}

const Legal = () => <p className="text-center text-xs text-stone-500">By continuing you agree to our <Link href="/terms" className="underline underline-offset-2 hover:text-stone-700">Terms</Link> and <Link href="/privacy" className="underline underline-offset-2 hover:text-stone-700">Privacy policy</Link>.</p>;

// The email typed on the sign-up form, handed to the sign-in form (this tab only; never in the address).
const EMAIL_KEY = "cv-email";
const takeEmail = () => { try { const e = sessionStorage.getItem(EMAIL_KEY); sessionStorage.removeItem(EMAIL_KEY); return e; } catch { return null; } };

export function LoginForm({ next, google = false, problem, connectEmail, last, notice }: { notice?: string; next?: string; google?: boolean; problem?: string; connectEmail?: string; last?: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  useNudge(pending);
  const form = useRef<HTMLFormElement>(null);
  const [back, setBack] = useState(false);
  // Without Google there is only one way in, so its form is simply there.
  const [byEmail, setByEmail] = useState(!google || !!connectEmail || !!notice);
  // The password stays in the form (just hidden) while the authenticator code is checked. If the page was reloaded in
  // between it's gone, so ask for it again.
  useEffect(() => { if (state?.step === "verify") setBack(!(form.current?.elements.namedItem("password") as HTMLInputElement | null)?.value); }, [state]);
  const box = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement | null;
  useEffect(() => {
    const email = takeEmail();
    if (!email) return;
    setByEmail(true);
    const el = form.current?.elements.namedItem("email") as HTMLInputElement | null;
    if (el && !el.value) el.value = email;
  }, []);
  const verifying = state?.step === "verify" && !back;
  // data-email makes the photo above shorter (login/page.tsx), so the boxes stay clear of the keyboard.
  return (
    <form ref={form} action={action} onSubmit={keepFields(action)} className="space-y-3.5" data-email={byEmail || undefined}>
      <input type="hidden" name="next" value={next || ""} />
      {connectEmail && <input type="hidden" name="connect" value="1" />}
      {problem && !state && <div role="alert" className={`rounded-xl p-3 text-sm ${connectEmail ? "bg-brand-50 text-brand-900" : "bg-maroon-50 text-maroon-600"}`}>{problem}</div>}
      {notice && !state && <div role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">{notice}</div>}
      {!byEmail && (
        <div className="space-y-4">
          <GoogleButton next={next} last={last === "google"} />
          <EmailButton label="Continue with email or phone" last={last === "email"} onClick={() => { setByEmail(true); requestAnimationFrame(() => box("email")?.focus({ preventScroll: true })); }} />
        </div>
      )}
      <div className={verifying || !byEmail ? "hidden" : "space-y-3.5"}>
      <IconInput icon={Mail}><input name="email" required className="input pl-11" placeholder="Email or phone number" autoComplete="username" defaultValue={connectEmail} /></IconInput>
      <PasswordInput autoComplete="current-password" />
      <div className="flex items-center justify-between text-xs">
        <label className="flex items-center gap-2 text-stone-600">
          <input type="checkbox" name="remember" defaultChecked className="h-4 w-4 rounded accent-brand-700" /> Remember me
        </label>
        <Link href="/forgot" className="font-semibold text-brand-700 hover:underline">Forgot password?</Link>
      </div>
      </div>
      {verifying && <AppCodeStep pending={pending} onBack={() => setBack(true)} />}
      {state?.error && <div role="alert" className="rounded-xl bg-maroon-50 p-3 text-sm text-maroon-600">{state.error}</div>}
      {!verifying && byEmail && <button className="btn-primary btn-lg w-full" disabled={pending}>{pending ? "Signing in…" : connectEmail ? "Sign in and connect Google" : "Sign in"}</button>}
      {!verifying && byEmail && google && !connectEmail && <button type="button" onClick={() => setByEmail(false)} className="w-full py-1 text-center text-sm font-semibold text-stone-500 hover:text-stone-700">Other ways to sign in</button>}
      <p className="pt-1 text-center text-sm text-stone-500"><Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-brand-700 hover:underline">Create free account</Link></p>
      <Legal />
    </form>
  );
}

const roles = [
  { id: "tenant", title: "Tenant", body: "Find a home, pay rent, request services", icon: UserRound, tone: "bg-brand-800 text-gold-300" },
  { id: "landlord", title: "Landlord", body: "CasaVilla manages it; you see the rent come in", icon: Home, tone: "bg-gold-400 text-brand-950" },
  { id: "provider", title: "Service provider", body: "Offer your services, get hired", icon: Wrench, tone: "bg-brand-800 text-gold-300" },
  { id: "agent", title: "Agent", body: "List land and property for sale, or run short stays", icon: Tag, tone: "bg-gold-400 text-brand-950" },
] as const;

export function RegisterForm({ role: initial, next, messaging = false, landlordCode, google = false, person }: { role?: string; next?: string; messaging?: boolean; landlordCode?: string; google?: boolean; person?: { name: string; email: string } }) {
  const [state, action, pending] = useActionState(register, undefined);
  useNudge(pending);
  const [role, setRole] = useState<string>(roles.some((r) => r.id === initial) ? initial! : "");
  // Nobody becomes a tenant just because they didn't choose.
  const [ask, setAsk] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const needRole = role ? undefined : () => { setAsk(true); top.current?.scrollIntoView({ block: "center", behavior: "smooth" }); };
  const [byEmail, setByEmail] = useState(!google || !!person);
  const [editing, setEditing] = useState(false);
  // Chosen before going to Google: shown as one line, still easy to change.
  const [picking, setPicking] = useState(!person || !roles.some((r) => r.id === initial));
  const verifying = state?.step === "verify" && !editing;
  useEffect(() => { if (state?.step === "verify") setEditing(false); }, [state]);
  const form = useRef<HTMLFormElement>(null);
  const signIn = next ? `/login?next=${encodeURIComponent(next)}` : "/login";
  const keepEmail = () => { const e = person?.email ?? (form.current?.elements.namedItem("email") as HTMLInputElement | null)?.value; try { if (e) sessionStorage.setItem(EMAIL_KEY, e); } catch {} };
  return (
    <form ref={form} onSubmit={keepFields(action)} className="space-y-3.5">
      <input type="hidden" name="next" value={next || ""} />
      <input type="hidden" name="role" value={role} />
      {person && <input type="hidden" name="google" value="1" />}
      {/* The details stay in the form (just hidden) while the code is checked, so nothing has to be typed twice. */}
      <div className={verifying ? "hidden" : "space-y-3.5"}>
        <div ref={top} className="space-y-2.5">
          {ask && !role && <div role="alert" className="rounded-xl bg-gold-50 p-3 text-sm font-medium text-gold-700">First choose who you are.</div>}
          {!picking && <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-stone-500">Signing up as <button type="button" onClick={() => setPicking(true)} className="rounded-lg px-2 py-1 text-sm normal-case tracking-normal text-brand-700 hover:underline">Change</button></div>}
          {roles.filter((r) => picking || r.id === role).map((r) => {
            const on = role === r.id;
            return (
              <button type="button" key={r.id} onClick={() => setRole(r.id)} aria-pressed={on}
                className={`flex w-full items-center gap-3.5 rounded-2xl border bg-white p-3.5 text-left transition ${on ? "border-brand-700 ring-4 ring-brand-100" : "border-stone-200 hover:border-stone-300"}`}>
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${r.tone}`}><r.icon className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-brand-950">{r.title}</span>
                  <span className="block text-xs text-stone-500">{r.body}</span>
                </span>
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? "border-brand-700 bg-brand-700 text-white" : "border-stone-300"}`}>{on && <Check className="h-3 w-3" />}</span>
              </button>
            );
          })}
        </div>
        {/* After the choice, so Google brings them back as who they said they are. */}
        {!byEmail && (
          <div className="space-y-4 pt-2">
            <GoogleButton next={next} role={role} code={role === "tenant" ? landlordCode : undefined} needRole={needRole} />
            <EmailButton label="Continue with email" onClick={() => (needRole ? needRole() : setByEmail(true))} />
          </div>
        )}
        <div className={byEmail ? "space-y-3.5" : "hidden"}>
        <div className="pt-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Your details</div>
        <IconInput icon={User}><input name="name" required className="input pl-11" placeholder="Full name" autoComplete="name" defaultValue={person?.name} /></IconInput>
        {role === "agent" && <IconInput icon={Building}><input name="businessName" className="input pl-11" placeholder="Agency name (optional)" /></IconInput>}
        {role === "provider" && (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <IconInput icon={Building}><input name="businessName" className="input pl-11" placeholder="Business name" /></IconInput>
            <input name="area" className="input" placeholder="Area you serve, e.g. Rubaga" />
          </div>
        )}
        <IconInput icon={Phone}><input name="phone" required inputMode="tel" className="input pl-11" placeholder="Phone (Mobile Money), e.g. 0772 123456" autoComplete="tel" /></IconInput>
        {person ? (
          <div className="flex items-center gap-2 rounded-xl bg-brand-50 p-3 text-sm text-brand-900"><Check className="h-4 w-4 shrink-0" /><span className="min-w-0 break-words">Email confirmed by Google: <b>{person.email}</b></span></div>
        ) : (
          <>
            <IconInput icon={Mail}><input name="email" type="email" required className="input pl-11" placeholder="Email address" autoComplete="email" /></IconInput>
            <PasswordInput autoComplete="new-password" minLength={8} />
          </>
        )}
        {role === "tenant" && <ExistingTenant landlordCode={landlordCode} />}
        {messaging && <label className="flex items-start gap-2.5 text-xs text-stone-600">
          <input type="checkbox" defaultChecked onChange={(e) => { const h = e.currentTarget.form?.elements.namedItem("optIn") as HTMLInputElement | null; if (h) h.value = e.currentTarget.checked ? "on" : "off"; }} className="mt-0.5 h-4 w-4 shrink-0 rounded accent-brand-700" />
          <span>Send me rent reminders, receipts and updates on WhatsApp or SMS</span>
        </label>}
        <input type="hidden" name="optIn" defaultValue="on" />
        {role && role !== "tenant" && <p className="text-xs text-stone-500">{role === "agent" ? "CasaVilla checks every agent before their listings go public: after signing up, upload your ID and the signed CasaVilla agent agreement." : `CasaVilla reviews new ${role === "landlord" ? "landlords" : "providers"} before they appear publicly. You can set up your account straight away.`}</p>}
        </div>
      </div>
      {verifying && <CodeStep state={state} pending={pending} onBack={() => setEditing(true)} backLabel="Change my details" />}
      {state?.error && <div role="alert" className="rounded-xl bg-maroon-50 p-3 text-sm text-maroon-600">{state.error}{state.exists && <> <Link href={signIn} onClick={keepEmail} className="font-semibold underline">Sign in</Link></>}</div>}
      {!verifying && byEmail && <button className="btn-primary btn-lg w-full" disabled={pending} onClick={(e) => { if (needRole) { e.preventDefault(); needRole(); } }}>{pending ? "Please wait…" : "Get started"}</button>}
      {!verifying && <Legal />}
      <p className="pt-1 text-center text-sm text-stone-500">{person ? "Already have a CasaVilla account?" : "Already registered?"} <Link href={signIn} className="font-semibold text-brand-700 hover:underline">Sign in</Link></p>
    </form>
  );
}

/** The code from an office account's authenticator app, or one of its backup codes. */
function AppCodeStep({ pending, onBack }: { pending: boolean; onBack: () => void }) {
  const [backup, setBackup] = useState(false);
  return (
    <div className="space-y-3.5">
      <div className="flex items-start gap-3 rounded-2xl border border-brand-100 bg-brand-50/70 p-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white"><ShieldCheck className="h-5 w-5" /></span>
        <div className="text-sm text-brand-950">
          <div className="font-semibold">{backup ? "Use a backup code" : "Open your authenticator app"}</div>
          <div className="text-stone-600">{backup ? "One of the codes you saved when you set up the app. Each works once." : "Type the 6-digit code it shows for CasaVilla."}</div>
        </div>
      </div>
      <IconInput icon={ShieldCheck}>
        {backup
          ? <input key="b" name="code" required autoComplete="off" autoCapitalize="characters" autoFocus maxLength={20} aria-label="Backup code" className="input pl-11 font-mono" placeholder="XXXX-XXXX-XXXX" />
          : <input key="a" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} autoFocus aria-label="Code from the app" className="input pl-11 font-mono text-lg tracking-[0.4em]" placeholder="••••••"
              onInput={(e) => { const el = e.currentTarget; el.value = el.value.replace(/\D/g, "").slice(0, 6); if (el.value.length === 6) el.form?.requestSubmit(); }} />}
      </IconInput>
      <button className="btn-primary btn-lg w-full" disabled={pending}>{pending ? "Checking…" : "Sign in"}</button>
      <div className="flex items-center justify-between text-xs">
        <button type="button" onClick={onBack} className="font-semibold text-stone-500 hover:text-stone-700">← Back</button>
        <button type="button" onClick={() => setBackup(!backup)} className="font-semibold text-brand-700">{backup ? "Use the app instead" : "Lost your phone? Use a backup code"}</button>
      </div>
    </div>
  );
}

/** "We sent a code to 0772 •••456" + the 6-digit box, a resend timer and the confirm button. */
function CodeStep({ state, pending, onBack, backLabel, confirmLabel = "Confirm & create account" }: { state: NonNullable<CodeState>; pending: boolean; onBack?: () => void; backLabel?: string; confirmLabel?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const wait = Math.max(0, 45 - Math.floor((now - (state.sentAt ?? 0)) / 1000));
  const via = state.channel === "email" ? "email" : state.channel === "whatsapp" ? "WhatsApp" : state.channel === "sms" ? "SMS" : "WhatsApp or SMS";
  return (
    <div className="space-y-3.5">
      <div className="flex items-start gap-3 rounded-2xl border border-brand-100 bg-brand-50/70 p-3.5">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${state.channel === "email" ? "bg-brand-700" : "bg-[#25D366]"}`}>{state.channel === "email" ? <Mail className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}</span>
        <div className="text-sm text-brand-950">
          <div className="font-semibold">Check your {via}</div>
          <div className="text-stone-600">We sent a 6-digit code to <b>{state.sentTo}</b>.</div>
        </div>
      </div>
      {state.testCode && <div className="rounded-xl border border-dashed border-gold-400 bg-gold-50 p-3 text-xs text-gold-700">Test mode — codes aren&apos;t being sent yet, so the code is shown here: <b className="font-mono text-base tracking-widest">{state.testCode}</b></div>}
      <IconInput icon={ShieldCheck}>
        <input name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} autoFocus
          className="input pl-11 font-mono text-lg tracking-[0.4em]" placeholder="••••••"
          onInput={(e) => { const el = e.currentTarget; el.value = el.value.replace(/\D/g, "").slice(0, 6); if (el.value.length === 6) el.form?.requestSubmit(); }} />
      </IconInput>
      <button className="btn-primary btn-lg w-full" disabled={pending}>{pending ? "Checking…" : confirmLabel}</button>
      <div className="flex items-center justify-between text-xs">
        {onBack ? <button type="button" onClick={onBack} className="font-semibold text-stone-500 hover:text-stone-700">← {backLabel}</button> : <span />}
        <button type="submit" name="intent" value="resend" formNoValidate disabled={wait > 0 || pending} className="font-semibold text-brand-700 disabled:text-stone-400">
          {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
        </button>
      </div>
    </div>
  );
}

/** Forgot password: email → code by email → new password. */
export function ForgotForm() {
  const [state, action, pending] = useActionState(resetPassword, undefined);
  useNudge(pending);
  const [email, setEmail] = useState("");
  const step = state?.step;
  return (
    <form onSubmit={keepFields(action)} className="space-y-3.5">
      <div className={step ? "hidden" : ""}>
        <IconInput icon={Mail}><input name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input pl-11" placeholder="Email address on your account" autoComplete="email" /></IconInput>
      </div>
      {step === "verify" && <CodeStep state={state!} pending={pending} confirmLabel="Continue" />}
      {step === "choose" && (
        <>
          <input type="hidden" name="ticket" value={state!.ticket} />
          <div className="flex items-center gap-2 rounded-xl bg-brand-50 p-3 text-sm text-brand-900"><Check className="h-4 w-4" /> Email confirmed. Choose a new password.</div>
          {state!.accounts && (
            <fieldset className="space-y-2">
              <legend className="label">Which account?</legend>
              {state!.accounts.map((a) => (
                <label key={a.id} className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-white p-3 text-sm has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50">
                  <input type="radio" name="account" value={a.id} required className="accent-brand-700" /> {a.label}
                </label>
              ))}
            </fieldset>
          )}
          <PasswordInput autoComplete="new-password" minLength={8} placeholder="New password (8+ characters)" />
          <button className="btn-primary btn-lg w-full" disabled={pending}>{pending ? "Saving…" : "Save & sign in"}</button>
        </>
      )}
      {state?.error && <div role="alert" className="rounded-xl bg-maroon-50 p-3 text-sm text-maroon-600">{state.error}</div>}
      {!step && <button className="btn-primary btn-lg w-full" disabled={pending}>{pending ? "Sending…" : "Send me a code"}</button>}
      <p className="pt-1 text-center text-sm text-stone-500"><Link href="/login" className="font-semibold text-brand-700 hover:underline">Back to sign in</Link></p>
    </form>
  );
}

/** "Already renting?" — links a new tenant to their landlord by the landlord's CasaVilla code (never their phone). */
export function ExistingTenant({ landlordCode }: { landlordCode?: string }) {
  const [on, setOn] = useState(!!landlordCode);
  return (
    <div className={`rounded-2xl border p-3.5 transition ${on ? "border-brand-700 bg-brand-50/60" : "border-stone-200 bg-white"}`}>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" name="existing" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded accent-brand-700" />
        <span>
          <span className="block text-sm font-semibold text-brand-950">I already rent a home</span>
          <span className="block text-xs text-stone-500">Enter your landlord&apos;s CasaVilla code and we&apos;ll connect you, so you can pay rent and report repairs in the app.</span>
        </span>
      </label>
      {on && (
        <div className="mt-3 space-y-2.5">
          <IconInput icon={KeyRound}><input name="landlordCode" required autoCapitalize="characters" autoComplete="off" defaultValue={landlordCode} className="input pl-11 uppercase" placeholder="CasaVilla code, e.g. CV-7K2M9P" /></IconInput>
          <input name="unitNote" className="input" maxLength={120} placeholder="Your house / unit (optional), e.g. Rubaga Court Apt A2" />
          <p className="text-[12px] text-stone-500">No code? Ask the CasaVilla office. CasaVilla confirms before anything is linked.</p>
        </div>
      )}
    </div>
  );
}

/** "Confirm your number" on the profile, for accounts made before phone codes existed. */
export function PhoneCheck() {
  const [state, action, pending] = useActionState(startPhoneCheck, undefined);
  useNudge(pending);
  if (state?.step === "done") return <div className="flex items-center gap-2 text-sm font-semibold text-brand-700"><Check className="h-4 w-4" /> Number confirmed</div>;
  return (
    <form onSubmit={keepFields(action)} className="space-y-3">
      {state?.step === "verify" ? <CodeStep state={state} pending={pending} confirmLabel="Confirm number" /> : <button className="btn-outline btn-sm" disabled={pending}>{pending ? "Sending…" : "Confirm my number"}</button>}
      {state?.error && <div role="alert" className="rounded-xl bg-maroon-50 p-3 text-sm text-maroon-600">{state.error}</div>}
    </form>
  );
}
