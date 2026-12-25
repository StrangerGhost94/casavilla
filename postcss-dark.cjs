/**
 * Dark theme, generated from the light one.
 *
 * Runs after Tailwind. For every rule that sets a colour, it adds a dark copy of that rule which applies when
 * the phone is in dark mode (unless the person picked Light in Profile → Appearance) or when they picked Dark.
 * Colours are mapped by the role they play, because the same colour does different jobs: brand-950 is the dark
 * green header background and also the heading text on white cards. So backgrounds, text and borders each have
 * their own table, and anything not in a table (green headers, gold buttons, white text) stays as it is.
 *
 * Gold and other light backgrounds stay light in dark mode, so the text on them must stay dark. Mapped text
 * colours read a CSS variable first (--cv-ink-<hex>); those light backgrounds set it back to the original
 * colour, and everything inside them inherits it.
 *
 * The five rules it follows:
 *  1. The page is dark grey, never black, so there is room for depth.
 *  2. The closer something is to you, the lighter it is: page, card, raised (menus, search box, money cards), sheet.
 *     Shadows hardly show on dark, so they turn black and faint instead of glowing green.
 *  3. Titles are off-white, everything else is grey. Nothing is pure white.
 *  4. Green is softened: main buttons, ticks and chosen chips are pale green with dark text. Headers and money cards
 *     are grey with a hint of green, not blocks of colour.
 *  5. All text is at least 4.5:1 against what is behind it (tests/dark.test.ts checks the tables).
 *
 * A rule can also name its own dark background in globals.css with --dark-bg: #hex (see "Dark surfaces" there).
 *
 * Printing always uses the light design.
 */

const BG = {
  "#ffffff": "#1c201e", // cards (only when opaque; white/10 overlays on green stay as they are)
  "#f6f4ee": "#121514", // cream: the page
  "#efece3": "#171a19", // cream-100
  "#fafaf9": "#232826", // stone-50
  "#f5f5f4": "#292f2c", // stone-100
  "#e7e5e4": "#363d3a", // stone-200
  "#d6d3d1": "#454d49", // stone-300
  "#eef5f1": "#202c26", // brand-50
  "#d9eae1": "#28382f", // brand-100
  "#b3d4c3": "#33473d", // brand-200
  "#7fb59b": "#476557", // brand-300
  "#0e3628": "#22302a", // brand-900: money cards, banners (raised, with a hint of green)
  "#09251b": "#161c19", // brand-950: marketplace headers, footers, shades over photos
  "#fbf6ea": "#2a2619", // gold-50
  "#f4e8c9": "#38301f", // gold-100
  "#fdf0ef": "#2d1f1d", // maroon-50
  "#f9d7d4": "#3d2825", // maroon-100
  "#a92d23": "#a9433a", // maroon-600 (solid: white text)
  "#86231b": "#8f3a32", // maroon-700
  "#f0f9ff": "#1b2731", // sky-50
  "#0369a1": "#2f688c", // sky-700 (solid: white text)
  "#fffbeb": "#2b2619", // amber-50
};

// Solid greens on small things you tap or that say "done" (main buttons, ticks, chosen chips, progress bars): pale and
// soft, with dark text and icons on them. Only flat backgrounds; gradients use GRADIENT.
const SOLID = {
  "#124331": "#8ec4a9", // brand-800
  "#17523b": "#8ec4a9", // brand-700
  "#1d6146": "#7db498", // brand-600
  "#2a7556": "#7db498", // brand-500
};
const SOLID_HOVER = "#a2d1b9"; // a pale button gets lighter under the mouse
const ON_SOLID = "#10261c"; // text and icons on them
const GRADIENT = { "#124331": "#2a3b33" }; // the picture shown when a home has no photo

const TEXT = {
  "#ffffff": "#e8ebe9", // white: headers, money cards, photos
  "#ddbb66": "#dcc07c", // gold-300
  "#1c1917": "#e6e9e7", // stone-900
  "#292524": "#dfe3e1", // stone-800
  "#44403c": "#c9cecb", // stone-700
  "#57534e": "#b1b8b4", // stone-600
  "#78716c": "#a3aaa6", // stone-500
  "#a8a29e": "#9aa19d", // stone-400
  "#625b56": "#a3aaa6", // stone-500 as text (tailwind.config.ts)
  "#706a65": "#9aa19d", // stone-400 as text
  "#d6d3d1": "#6b736f", // stone-300 (decorative arrows)
  "#09251b": "#e6e9e7", // brand-950
  "#0e3628": "#dfe5e2", // brand-900
  "#124331": "#c4dbcf", // brand-800
  "#17523b": "#9bcbb2", // brand-700
  "#1d6146": "#8fc0a7", // brand-600
  "#865f24": "#dcc58a", // gold-700
  "#a87b2c": "#d6bb78", // gold-600
  "#86231b": "#eba9a0", // maroon-700
  "#a92d23": "#e8978c", // maroon-600
  "#c2372b": "#eaa096", // maroon-500
  "#0369a1": "#9cc3de", // sky-700
  "#075985": "#aecfe6", // sky-800
  "#b45309": "#dfbf7d", // amber-700
  "#92400e": "#e6ca90", // amber-800
  "#9ca3af": "#9aa19d", // Tailwind's default placeholder colour
};

const BORDER = {
  "#ffffff": "#1c201e", // white rings cut an icon out of its card (opaque only)
  "#f5f5f4": "#2b302e", // stone-100
  "#e7e5e4": "#363c39", // stone-200
  "#d6d3d1": "#4d5551", // stone-300
  "#d9eae1": "#354a40", // brand-100
  "#b3d4c3": "#405a4e", // brand-200
  "#7fb59b": "#5b7d6d", // brand-300
  "#e9d397": "#544a2e", // gold-200
  "#f9d7d4": "#543631", // maroon-100
  "#f4e8c9": "#38301f", // gold-100 (rings)
  "#124331": "#8ec4a9", // brand-800 (chosen options)
  "#17523b": "#8ec4a9", // brand-700
  "#1d6146": "#7db498", // brand-600
  "#2a7556": "#7db498", // brand-500 (the field you are typing in)
  "#f0eee9": "#2b302e", // phone table rows (globals.css)
  "#e5e7eb": "#363c39", // Tailwind's default border colour (a plain "border" with no colour class)
};

const ROLE = {
  "background-color": "bg", background: "bg",
  "--tw-gradient-from": "bg", "--tw-gradient-to": "bg", "--tw-gradient-via": "bg",
  color: "text", fill: "text", stroke: "text", "caret-color": "text", "text-decoration-color": "text",
  "-webkit-text-fill-color": "text",
  "border-color": "border", border: "border", "border-top": "border", "border-right": "border",
  "border-bottom": "border", "border-left": "border", outline: "border", "border-top-color": "border", "border-right-color": "border",
  "border-bottom-color": "border", "border-left-color": "border", "border-x-color": "border", "border-y-color": "border",
  "accent-color": "border", "outline-color": "border", "--tw-ring-color": "border", "--tw-ring-offset-color": "border",
};
const TABLE = { bg: BG, text: TEXT, border: BORDER };

const LIGHT = ':root:not([data-theme="light"])';
const DARK = ':root[data-theme="dark"]';

const hex2 = (n) => n.toString(16).padStart(2, "0");
const toHex = (r, g, b) => `#${hex2(+r)}${hex2(+g)}${hex2(+b)}`;
const triplet = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const expand3 = (h) => (h.length === 4 ? "#" + [...h.slice(1)].map((c) => c + c).join("") : h).toLowerCase();

// Finds the colours in a declaration value: rgb(r g b), rgb(r g b / alpha) (alpha may hold var(...)), #rgb, #rrggbb.
function findColours(value) {
  const out = [];
  let i = 0;
  while (i < value.length) {
    if (value.startsWith("rgb(", i)) {
      let depth = 0, j = i + 3;
      for (; j < value.length; j++) {
        if (value[j] === "(") depth++;
        else if (value[j] === ")" && --depth === 0) break;
      }
      const inner = value.slice(i + 4, j);
      const m = inner.match(/^\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)\s*(?:\/\s*(.+))?$/s);
      if (m) out.push({ start: i, end: j + 1, hex: toHex(m[1], m[2], m[3]), alpha: m[4] ? m[4].trim() : null });
      i = j + 1;
    } else if (value[i] === "#") {
      const m = value.slice(i).match(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
      if (m) { out.push({ start: i, end: i + m[0].length, hex: expand3(m[0]), alpha: null }); i += m[0].length; }
      else i++;
    } else i++;
  }
  return out;
}
const isOpaque = (alpha) => alpha == null || /^var\(--tw-[a-z-]+opacity,\s*1\)$/.test(alpha) || alpha === "1";
// How see-through a colour is: 1 for solid (including Tailwind's opacity variable), else the number given.
const alphaOf = (alpha) => { if (isOpaque(alpha)) return 1; const n = parseFloat(alpha); return Number.isNaN(n) ? 1 : n; };

function mapValue(prop, value, hover) {
  if (prop === "--dark-bg") return { prop: "background-color", value };
  // Shadows: the light ones are tinted green, which on a dark page looks like a glow.
  if (prop === "--tw-shadow") return /rgba\(14, 54, 40/.test(value) ? { value: value.replace(/rgba\(14, 54, 40, ([\d.]+)\)/g, (_, a) => `rgb(0 0 0 / ${+a > 0.1 ? 0.35 : 0.12})`) } : null;
  const role = ROLE[prop];
  if (!role) return null;
  const flat = prop === "background-color";
  const solid = (hex) => (!flat ? undefined : hover && hex === "#0e3628" ? SOLID_HOVER : SOLID[hex]);
  const table = role === "bg" && !flat ? { ...BG, ...GRADIENT } : TABLE[role];
  const found = findColours(value);
  // No colour to map (transparent, currentColor, inherit, a variable): still copy it, so it keeps winning over
  // dark defaults the way it does in light mode (e.g. border-transparent against the default border colour).
  if (!found.length) return { value, lightBg: null };
  let changed = false, lightBg = null, onSolid = null, result = "", last = 0;
  for (const c of found) {
    // A pale line in a drawing is the empty track of a ring or chart: a surface, not text.
    let dark = solid(c.hex) ?? table[c.hex] ?? (role === "text" && prop !== "color" ? BG[c.hex] : undefined);
    if (flat && dark) onSolid = !!solid(c.hex);
    // Faint white (under 50%) is a highlight on green headers or photos: leave it alone. Mostly-white
    // (bg-white/70, /90, /95) is a surface - sticky bars, empty states, buttons over photos - so it turns dark too.
    if (dark && c.hex === "#ffffff" && role !== "text" && (role === "border" ? !isOpaque(c.alpha) : alphaOf(c.alpha) < 0.5)) dark = null;
    // Gradient end stops are the same colour at 0 opacity.
    if (dark && c.alpha === "0" && role === "bg") dark = table[c.hex];
    let rep = value.slice(c.start, c.end);
    if (dark) {
      changed = true;
      const a = c.alpha ? ` / ${c.alpha}` : "";
      rep = role === "text" && TEXT[c.hex]
        ? `rgb(var(--cv-ink-${c.hex.slice(1)}, ${triplet(dark)})${a})`
        : `rgb(${triplet(dark)}${a})`;
    } else if (role === "bg" && prop === "background-color" && luminance(c.hex) > 0.35 &&
      (isOpaque(c.alpha) || parseFloat(c.alpha) >= 0.7)) {
      // Stays light (gold buttons, yellow badges, mostly-white buttons on photos): keep dark text on it.
      lightBg = true;
    }
    result += value.slice(last, c.start) + rep;
    last = c.end;
  }
  result += value.slice(last);
  // Unchanged colours are copied too: dark rules weigh more than light ones, so every colour rule needs its dark
  // twin, or a light hover colour (say hover:bg-brand-800) would lose to a dark card colour on the same element.
  return { value: changed ? result : value, lightBg, onSolid };
}

// Dark text on the pale greens; put back to light inside anything dark that sits on one (a red count on a button).
const INK_SOLID = ["ffffff", "ddbb66"].map((hex) => [`--cv-ink-${hex}`, triplet(ON_SOLID)]);
const INK_DARK = ["ffffff", "ddbb66"].map((hex) => [`--cv-ink-${hex}`, triplet(TEXT[`#${hex}`])]);
const INK_RESET = Object.keys(TEXT).map((hex) => [`--cv-ink-${hex.slice(1)}`, triplet(hex)]);

function insideSkipped(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === "atrule" && (/keyframes$/.test(p.name) || (p.name === "media" && /\bprint\b/.test(p.params)))) return true;
  }
  return false;
}

// Anything inside an element with class "cv-light" keeps the light design (receipts are paper). The dark rules
// skip those elements; the :not() goes before any pseudo-element (::placeholder, ::before), where it must sit.
const NOT_LIGHT = ":not(.cv-light, .cv-light *)";
function island(s) {
  const at = s.indexOf("::");
  return at === -1 ? s + NOT_LIGHT : s.slice(0, at) + NOT_LIGHT + s.slice(at);
}
// Splits a selector list on its top-level commas only (Tailwind writes :where(a, b) inside some selectors).
function splitList(selector) {
  const out = []; let depth = 0, cur = "";
  for (const ch of selector) {
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}
function prefix(selector, root) {
  return splitList(selector).map((s) => s.trim()).filter((s) => !/^(html$|:root)/.test(s)).map((s) => (/^html[:.[]/.test(s) ? island(root + s.slice(4)) : `${root} ${island(s)}`)).join(", ");
}

module.exports = () => ({
  postcssPlugin: "casavilla-dark",
  OnceExit(root, { AtRule, Rule }) {
    const jobs = [];
    root.walkRules((rule) => {
      if (insideSkipped(rule) || rule.selector.includes(LIGHT) || rule.selector.includes(DARK)) return;
      const decls = [];
      let lightBg = false, onSolid = null;
      rule.each((d) => {
        if (d.type !== "decl") return;
        const m = mapValue(d.prop, d.value, rule.selector.includes(":hover"));
        if (!m) return;
        decls.push({ prop: m.prop ?? d.prop, value: m.value, important: d.important });
        if (m.lightBg) lightBg = true;
        if (m.onSolid != null) onSolid = m.onSolid;
      });
      if (!decls.length && !lightBg) return;
      if (lightBg) for (const [prop, value] of INK_RESET) decls.push({ prop, value });
      else if (onSolid != null) for (const [prop, value] of onSolid ? INK_SOLID : INK_DARK) decls.push({ prop, value });
      jobs.push({ rule, decls });
    });
    for (const { rule, decls } of jobs) {
      const auto = prefix(rule.selector, LIGHT);
      const forced = prefix(rule.selector, DARK);
      if (!auto) continue;
      const media = new AtRule({ name: "media", params: "screen and (prefers-color-scheme: dark)" });
      const a = new Rule({ selector: auto });
      const screen = new AtRule({ name: "media", params: "screen" });
      const f = new Rule({ selector: forced });
      for (const d of decls) { a.append({ ...d }); f.append({ ...d }); }
      media.append(a);
      screen.append(f);
      rule.after(screen);
      rule.after(media);
    }
  },
});
module.exports.postcss = true;
module.exports.colours = { BG, SOLID, SOLID_HOVER, ON_SOLID, TEXT, BORDER };
