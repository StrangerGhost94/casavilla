// The dark theme's own rules (postcss-dark.cjs): no pure black or white, closer is lighter, and readable text everywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DARK_BAR } from "../src/lib/theme";

const { BG, SOLID, SOLID_HOVER, ON_SOLID, TEXT } = createRequire(__filename)("../postcss-dark.cjs").colours as { BG: Record<string, string>; SOLID: Record<string, string>; SOLID_HOVER: string; ON_SOLID: string; TEXT: Record<string, string> };
const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const css = readFileSync("src/app/globals.css", "utf8");
const surface = (name: string) => css.match(new RegExp(`${name}[^{]*\\{ --dark-bg: (#[0-9a-f]{6})`))![1];

test("closer is lighter, and nothing is pure black or white", () => {
  const levels = [BG["#f6f4ee"], BG["#ffffff"], surface("\\.shadow-float"), surface("\\.animate-sheet-up"), surface("\\.tab-on")];
  levels.slice(1).forEach((c, i) => assert.ok(lum(c) > lum(levels[i]), `${c} is lighter than ${levels[i]}`));
  for (const c of [...Object.values(BG), ...Object.values(TEXT)]) assert.ok(!["#000000", "#ffffff"].includes(c));
  assert.equal(DARK_BAR, surface("\\.cv-head"), "the phone's status bar matches the top of the page");
});

test("text reads on every surface (4.5:1), and on the pale green buttons", () => {
  const surfaces = [BG["#f6f4ee"], BG["#ffffff"], BG["#fafaf9"], BG["#f5f5f4"], BG["#0e3628"], BG["#09251b"], surface("\\.shadow-float"), surface("\\.animate-sheet-up")];
  for (const [light, dark] of Object.entries(TEXT)) {
    if (light === "#d6d3d1") continue; // decorative arrows
    for (const s of surfaces) assert.ok(contrast(dark, s) >= 4.5, `${dark} on ${s}: ${contrast(dark, s).toFixed(2)}`);
  }
  for (const c of [...Object.values(SOLID), SOLID_HOVER]) assert.ok(contrast(ON_SOLID, c) >= 4.5);
  for (const c of [BG["#a92d23"], BG["#86231b"], BG["#0369a1"]]) assert.ok(contrast(TEXT["#ffffff"], c) >= 4.5);
});
