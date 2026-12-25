/** Readable by the launch screen (app/app/route.ts): which dashboard this phone opens on. It only ever holds a role, never who. */
export const START_COOKIE = "cv_start";
export const STARTS = ["landlord", "provider", "manager", "agent"];
/** What the cookie should hold for this person; "" for tenants and visitors, who start in the marketplace. */
export const startFor = (role?: string) => (role && STARTS.includes(role) ? role : "");

/** The addresses Railway gives out (casavilla-production.up.railway.app): the app's home before it had its own name. */
export const isOldHost = (host: string, site: string) => host.endsWith(".up.railway.app") && host !== new URL(site).host;

/** Opened from an icon that was added before the move: a phone never lets such an app leave its old address properly. */
export const movedPage = (site: string) => {
  const to = JSON.stringify(site).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>CasaVilla has moved</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0e3628"><meta name="robots" content="noindex">
<script>if(!(matchMedia("(display-mode: standalone)").matches||navigator.standalone))location.replace(${to})</script>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0e3628;color:#fff;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:22rem;padding:2rem 1.5rem}h1{font-size:1.5rem;line-height:1.25;margin:0 0 .75rem}ol{padding-left:1.2rem;margin:1rem 0 1.5rem}li{margin:.5rem 0}p{margin:0;color:rgba(255,255,255,.85)}
a{display:block;text-align:center;background:#d2a84a;color:#09251b;font-weight:600;text-decoration:none;border-radius:1rem;padding:.9rem 1rem}b{color:#fff}</style></head>
<body><main><h1>CasaVilla has a new address</h1><p>This icon still opens the old one, so signing in can't finish inside the app. It takes a minute to fix:</p>
<ol><li>Open <b>${new URL(site).host}</b> in Safari or Chrome.</li><li>Add it to your home screen from there.</li><li>Delete this old icon.</li></ol>
<p style="margin-bottom:1.25rem">Your account and everything in it are the same.</p><a href=${to}>Open CasaVilla</a></main></body></html>`;
};
