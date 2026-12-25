/** The phone's own bars (status bar, address bar) in dark mode: the colour of the bar at the top of our pages. */
export const DARK_BAR = "#161c19";

/** `viewport.themeColor`: the page's own green in light mode, the dark bar in dark mode. */
export const themeColor = (light: string) => [{ media: "(prefers-color-scheme: dark)", color: DARK_BAR }, { color: light }];

/**
 * Runs before the page draws (layout.tsx) and again when Appearance changes (ThemeChoice.tsx). When someone picks Light or
 * Dark themselves, the phone's bars must follow the app and not the phone: browsers use the first theme-color tag, so
 * ours goes on top of Next's, and goes away again for Automatic.
 */
export const THEME_SCRIPT = `(window.cvTheme=function(){try{var d=document,t=localStorage.getItem("cv-theme"),m=d.getElementById("cv-bar");if(t!=="light"&&t!=="dark")t="";if(t)d.documentElement.dataset.theme=t;else delete d.documentElement.dataset.theme;if(!t){if(m)m.remove();return}if(!m){m=d.createElement("meta");m.id="cv-bar";m.name="theme-color";d.head.prepend(m)}m.content=t==="dark"?"${DARK_BAR}":"#0e3628"}catch(e){}})()`;
