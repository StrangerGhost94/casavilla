"use client";
import { createContext, useCallback, useContext, useOptimistic, useTransition } from "react";
import { useNudge } from "./client";

/**
 * Shows the result of a tap at once, while the server is still being told. If the server says no, or the signal drops,
 * the screen goes back to how it was. Only for small things that are easy to undo: never money, approvals or messages.
 */
export function useInstant<T, A>(state: T, change: (now: T, a: A) => T) {
  const [now, apply] = useOptimistic(state, change);
  const [busy, start] = useTransition();
  useNudge(busy);
  const run = useCallback((a: A, send: () => Promise<unknown>) => start(async () => {
    apply(a);
    try { await send(); } catch (e) {
      // The server moving someone to another page (a refusal, signed out) arrives as an error Next.js has to see.
      if (String((e as { digest?: string })?.digest ?? "").startsWith("NEXT_")) throw e;
      window.dispatchEvent(new CustomEvent("cv-toast", { detail: "That didn't go through. Check your connection and try again." }));
    }
  }), [apply]);
  return { now, busy, run };
}

type Action = (fd: FormData) => Promise<unknown>;
const Switch = createContext<{ on: boolean; busy: boolean; flip: (action: Action, id: number, sendOn?: boolean) => void } | null>(null);

/** Something that is either on or off (a service in the directory, a published plan). Its label and button change together. */
export function OnOff({ on, children }: { on: boolean; children: React.ReactNode }) {
  const { now, busy, run } = useInstant<boolean, boolean>(on, (_, to) => to);
  const flip = (action: Action, id: number) => {
    const fd = new FormData();
    fd.set("id", String(id)); fd.set("on", now ? "0" : "1");
    run(!now, () => action(fd));
  };
  return <Switch.Provider value={{ on: now, busy, flip }}>{children}</Switch.Provider>;
}

export function OnOffLabel({ on, off, className = "pill" }: { on: string; off: string; className?: string }) {
  const s = useContext(Switch)!;
  return <span className={`${className} ${s.on ? "bg-brand-50 text-brand-700" : "bg-stone-100 text-stone-500"}`}>{s.on ? on : off}</span>;
}

/** `turnOff`/`turnOn`: what the button says while it is on, and while it is off. */
export function OnOffButton({ id, action, turnOff, turnOn, className = "btn-outline btn-sm", onClass }: { id: number; action: Action; turnOff: string; turnOn: string; className?: string; onClass?: string }) {
  const s = useContext(Switch)!;
  // Locked for the moment it takes, so two quick taps can't cross on the way.
  return <button type="button" disabled={s.busy} aria-busy={s.busy} onClick={() => s.flip(action, id)} className={`disabled:opacity-100 ${s.on ? className : onClass ?? className}`}>{s.on ? turnOff : turnOn}</button>;
}

/** A row that leaves the list the moment it is removed. Goes around the row; its button is <RemoveButton>. */
const Row = createContext<((action: Action, id: number) => void) | null>(null);
export function Removable({ children }: { children: React.ReactNode }) {
  const { now: gone, run } = useInstant<boolean, true>(false, () => true);
  const remove = (action: Action, id: number) => { const fd = new FormData(); fd.set("id", String(id)); run(true, () => action(fd)); };
  return gone ? null : <Row.Provider value={remove}>{children}</Row.Provider>;
}
export function RemoveButton({ id, action, label, ask, className, children }: { id: number; action: Action; label: string; ask?: string; className: string; children: React.ReactNode }) {
  const remove = useContext(Row)!;
  return <button type="button" aria-label={label} className={className} onClick={() => { if (!ask || confirm(ask)) remove(action, id); }}>{children}</button>;
}
