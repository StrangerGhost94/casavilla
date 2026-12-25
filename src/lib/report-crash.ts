/** Tells System health that a page broke on this phone. Errors from the server (they have a digest) are noted there already. */
export function reportCrash(error: Error & { digest?: string }) {
  if (error.digest || process.env.NODE_ENV !== "production") return;
  try {
    const body = JSON.stringify({ m: String(error.message).slice(0, 500), s: String(error.stack ?? "").slice(0, 1500), p: location.pathname });
    if (!navigator.sendBeacon?.("/api/crash", body)) fetch("/api/crash", { method: "POST", body, keepalive: true }).catch(() => {});
  } catch { /* reporting must never make things worse */ }
}
