/**
 * Where the installed app opens (manifest start_url): the launch screen. A page of its own, with nothing to load but
 * two pictures, so the phone keeps it (scripts/build-sw.mjs) and draws it at once, even with no connection. It asks for
 * the first real screen straight away and stays up only until that arrives. Nothing here waits on purpose.
 *
 * Which screen: middleware leaves it in a small cookie (START_COOKIE). Landlords, the office, providers and agents go to
 * their dashboard; tenants and visitors to the marketplace.
 */
import { START_COOKIE, STARTS } from "@/lib/start";

export const dynamic = "force-static";

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>CasaVilla</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0e3628"><meta name="robots" content="noindex">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="CasaVilla"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<script>(function(){var m=document.cookie.match(/(?:^|; )${START_COOKIE}=([a-z]+)/),r=m&&m[1];location.replace(${JSON.stringify(STARTS)}.indexOf(r)<0?"/":"/"+r)})()</script>
<noscript><meta http-equiv="refresh" content="0;url=/"></noscript>
<link rel="preload" as="image" href="/launch-720.webp" fetchpriority="high">
<style>
html,body{margin:0;background:#0e3628;overflow:hidden}
body{font-family:"Inter Variable",Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#fff;-webkit-font-smoothing:antialiased}
main{position:relative;height:100vh;height:100dvh;overflow:hidden;-webkit-user-select:none;user-select:none}
@media (display-mode:standalone){main{height:100lvh}}
.pic{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.top,.low{position:absolute;left:0;right:0}
.top{top:0;height:12rem;background:linear-gradient(to bottom,rgba(0,0,0,.45),transparent)}
.low{bottom:0;height:55%;background:linear-gradient(to top,rgba(0,0,0,.85),rgba(0,0,0,.45),transparent)}
.logo{position:absolute;left:0;right:0;top:calc(11vh + env(safe-area-inset-top));text-align:center}
.logo img{height:8rem;width:auto;filter:drop-shadow(0 3px 10px rgba(0,0,0,.45))}
.home{position:absolute;left:0;right:0;top:54%;margin-top:-4rem;display:flex;justify-content:center}
.home i{position:absolute;top:50%;width:14rem;height:14rem;transform:translateY(-50%);border-radius:50%;background:radial-gradient(closest-side,rgba(0,0,0,.5),transparent)}
.words{position:absolute;left:0;right:0;bottom:calc(4.5rem + env(safe-area-inset-bottom));padding:0 2rem;text-align:center;text-shadow:0 1px 2px rgba(0,0,0,.35)}
.words b{display:block;white-space:nowrap;font-weight:600;line-height:1.25;font-size:clamp(1.3rem,6.6vw,1.75rem)}
.words span{display:block;margin-top:.5rem;font-size:15px;color:rgba(255,255,255,.85)}
svg{position:relative;width:7.5rem;height:auto;overflow:visible;fill:none;stroke-linecap:round;stroke-linejoin:round}
.ln{stroke-dasharray:1;stroke-dashoffset:0;filter:drop-shadow(0 1px 3px rgba(0,0,0,.6))}
.win{fill:#d2a84a;stroke:#d2a84a;filter:drop-shadow(0 0 6px rgba(242,200,110,.95))}
@media (prefers-reduced-motion:no-preference){
svg{animation:out 2.4s ease-in-out infinite}
.ln{stroke-dashoffset:1;animation:a 2.4s ease-in-out infinite}.ln.b{animation-name:b}.ln.c{animation-name:c}
.win{opacity:0;animation:w 2.4s ease-out infinite}.win.b{animation-name:v}}
@keyframes a{0%{stroke-dashoffset:1}28%,100%{stroke-dashoffset:0}}
@keyframes b{0%,14%{stroke-dashoffset:1}44%,100%{stroke-dashoffset:0}}
@keyframes c{0%,36%{stroke-dashoffset:1}54%,100%{stroke-dashoffset:0}}
@keyframes w{0%,56%{opacity:0}60%{opacity:1}62%{opacity:.55}65%,100%{opacity:1}}
@keyframes v{0%,66%{opacity:0}70%,100%{opacity:1}}
@keyframes out{0%,88%{opacity:1}97%{opacity:0}100%{opacity:1}}
</style></head>
<body><main>
<img class="pic" src="/launch-720.webp" alt="" aria-hidden="true" draggable="false"><div class="top"></div><div class="low"></div>
<div class="logo"><img src="/logo-light-480.webp" width="720" height="350" alt="CasaVilla Property Management" draggable="false"></div>
<div class="home" role="status" aria-label="Loading"><i></i><svg viewBox="0 0 72 60" aria-hidden="true">
<path class="ln" pathLength="1" d="M5 31 L36 7 L67 31" stroke="#d2a84a" stroke-width="3.5"/><path class="ln" pathLength="1" d="M52 19 V10 H59 V24" stroke="#d2a84a" stroke-width="3"/>
<path class="ln b" pathLength="1" d="M14 27 V55 H58 V27" stroke="#f6f4ee" stroke-width="2.5"/><path class="ln c" pathLength="1" d="M31 55 V41 H41 V55" stroke="#f6f4ee" stroke-width="2.5"/>
<rect class="win" x="19" y="34" width="7" height="7" rx="1"/><rect class="win b" x="46" y="34" width="7" height="7" rx="1"/></svg></div>
<div class="words"><b>Connect. Manage. Grow.</b><span>Rent, stay or buy — all in one place.</span></div>
</main></body></html>`;

export function GET() {
  return new Response(HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate" } });
}
