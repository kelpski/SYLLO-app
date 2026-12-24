/**
 * Regenerates the Expo icon, Android adaptive icon (foreground + monochrome), splash and favicon
 * PNGs from the Zerrlo brand SVGs in packages/design-tokens/brand/.
 *   node scripts/generate-icons.mjs   (from apps/mobile)
 */
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const brand = join(here, "../../../packages/design-tokens/brand");
const out = join(here, "../assets/images");
const read = (f) => readFileSync(join(brand, f), "utf8");

const appIcon = read("zerrlo-app-icon.svg");
const mark = read("zerrlo-mark.svg");
// The app icon's mark group (light strokes, inside the 66% safe zone) on a transparent canvas.
const markGroup = appIcon.match(/<g transform[\s\S]*?<\/g>/)[0];
const transparent = (group) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" fill="none">${group}</svg>`;
const foreground = transparent(markGroup);
const monochrome = transparent(markGroup.replace(/stroke="#[0-9A-Fa-f]{6}"/g, 'stroke="#FFFFFF"'));

const png = (svg, size, file) => sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png().toFile(join(out, file));

await Promise.all([
  png(appIcon, 1024, "icon.png"),
  png(foreground, 1024, "adaptive-icon.png"),
  png(monochrome, 1024, "adaptive-icon-monochrome.png"),
  png(mark, 512, "splash-icon.png"),
  png(mark, 512, "splash-icon-dark.png"),
  png(appIcon, 48, "favicon.png"),
]);
console.log("Icons written to", out);
