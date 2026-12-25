/** "Android phone · Chrome" from a browser's own description of itself. */
export function deviceName(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const on = /iPad/.test(ua) ? "iPad" : /iPhone|iPod/.test(ua) ? "iPhone" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android phone" : "Android tablet")
    : /Windows/.test(ua) ? "Windows computer" : /Macintosh/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux computer" : "Unknown device";
  // Order matters: nearly every browser also calls itself Chrome or Safari.
  const by = /Edg(e|A|iOS)?\//.test(ua) ? "Edge" : /OPR\/|Opera|OPT\//.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return by ? `${on} · ${by}` : on;
}
