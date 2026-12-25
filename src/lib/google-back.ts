/**
 * The last step of "Continue with Google" when it began in the installed app. Usually the phone brings people back into
 * the app and this goes straight on, unseen. Some phones leave Google in a browser window on top of the app: then it says
 * so and closes itself, and the app underneath, which shares the sign-in, moves on by itself (GoogleButton).
 */
export function backInApp(to: string) {
  const js = (s: string) => JSON.stringify(s).replace(/</g, "\\u003c");
  const attr = to.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>You're signed in</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0e3628"><meta name="robots" content="noindex">
<script>var to=${js(to)},inApp=matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
if(inApp)location.replace(to);else{history.replaceState(null,"",to);try{new BroadcastChannel("cv-signed-in").postMessage(1)}catch(e){}setTimeout(function(){window.close()},400)}</script>
<noscript><meta http-equiv="refresh" content="0;url=${attr}"></noscript>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0e3628;color:#fff;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center}
main{padding:2rem 1.5rem;max-width:21rem;opacity:0;animation:s .2s .5s forwards}@keyframes s{to{opacity:1}}h1{font-size:1.4rem;margin:0 0 .5rem}p{margin:0 0 1.5rem;color:rgba(255,255,255,.85)}
a{display:block;background:#d2a84a;color:#09251b;font-weight:600;text-decoration:none;border-radius:1rem;padding:.9rem 1rem}</style></head>
<body><main><h1>You're signed in</h1><p>Close this window to go back to the CasaVilla app. It's ready for you.</p><a href="${attr}">Continue here instead</a></main></body></html>`;
}
