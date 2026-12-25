import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const week = "public, max-age=604800, stale-while-revalidate=2592000";
const dev = process.env.NODE_ENV !== "production";
// What pages may load and talk to: our own site, map tiles, and video tours. Anything a stray script tried to load from
// elsewhere, or send elsewhere, is blocked. Inline scripts stay allowed because Next.js needs them on pages built ahead of time.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://i.ytimg.com",
  "font-src 'self' data:",
  `connect-src 'self' blob:${dev ? " ws:" : ""}`,
  "media-src 'self' blob:",
  "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://www.tiktok.com https://www.facebook.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'",
].join("; ");
const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  poweredByHeader: false,
  // Loaded as is: its zip library names an optional Amazon package we don't use, which bundling would insist on.
  serverExternalPackages: ["exceljs"],
  // Checked on GitHub instead (.github/workflows/ci.yml), so deploys stay quick.
  eslint: { ignoreDuringBuilds: true },
  // React's own fixes for pages redrawing themselves and taps that open nothing, missing from the React inside Next.js 15.5.
  webpack(config) {
    config.module.rules.push({ test: /next[\\/]dist[\\/]compiled[\\/]react-dom[\\/]cjs[\\/]react-dom-client\.\w+\.js$/, enforce: "pre", use: fileURLToPath(new URL("./scripts/react-fixes.cjs", import.meta.url)) });
    return config;
  },
  // People get the page in pieces (skeleton first). Search engines and link previews get it whole, with every title and description in <head>.
  htmlLimitedBots: /bot|crawl|spider|slurp|google|bing|facebook|whatsapp|twitter|telegram|linkedin|slack|discord|lighthouse-seo/i,
  // iPhones and some browsers ask for the icon at fixed addresses, whatever the page says.
  async rewrites() {
    return [
      { source: "/:icon(apple-touch-icon.*\\.png)", destination: "/icons/apple-touch-icon.png" },
      { source: "/favicon.ico", destination: "/icons/favicon-48.png" },
    ];
  },
  // Files in public/ have no hash in their name, so a week (not forever). Next's own hashed files are already cached for a year.
  async headers() {
    // Every page: no framing by other sites (click-jacking), no guessing file types, HTTPS only, and less sent to other sites.
    const secure = { source: "/:path*", headers: [
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Strict-Transport-Security", value: "max-age=31536000" },
      { key: "Content-Security-Policy", value: csp },
      { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()" },
    ] };
    return [secure, ...["/:file(logo.*|launch.*)", "/icons/:path*", "/splash/:path*", "/og-image.jpg", "/icon.svg"].map((source) => ({
      source, headers: [{ key: "Cache-Control", value: week }],
    }))];
  },
};
export default nextConfig;
