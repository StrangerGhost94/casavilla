"use client";

// The last safety net: the page frame itself failed, so this brings its own (no shared styles or components).
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-UG">
      <body style={{ margin: 0, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 24, boxSizing: "border-box", fontFamily: "system-ui, sans-serif", background: "#0e3628", color: "#fff" }}>
        <main>
          <h1 style={{ fontSize: 22 }}>Something went wrong</h1>
          <p style={{ maxWidth: 320, lineHeight: 1.5 }}>Please try again. If it keeps happening, contact CasaVilla on WhatsApp +256 776 593 482.</p>
          {error.digest && <p style={{ fontSize: 12 }}>Problem code: {error.digest}</p>}
          <button type="button" onClick={reset} style={{ font: "inherit", fontWeight: 600, padding: "12px 22px", border: 0, borderRadius: 12, background: "#fff", color: "#0e3628" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
