/**
 * WCAG 2.x colour contrast utilities and small, dependency-free colour maths.
 * Used both at token-definition time (to derive accessible variants) and in tests.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Hsl {
  h: number;
  s: number;
  l: number;
}

/** WCAG thresholds. */
export const WCAG = {
  /** Normal body text, AA. */
  AA_TEXT: 4.5,
  /** Large text (≥ 18.66px bold / 24px regular) and UI components / graphics, AA. */
  AA_LARGE: 3,
  /** Normal body text, AAA. */
  AAA_TEXT: 7,
} as const;

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function hexToRgb(hex: string): Rgb {
  const match = HEX_RE.exec(hex.trim());
  if (!match?.[1]) throw new Error(`Invalid hex colour: ${hex}`);
  let value = match[1];
  if (value.length === 3) {
    value = value
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const int = Number.parseInt(value, 16);
  return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 };
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function rgbToHex({ r, g, b }: Rgb): string {
  const to = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase();
}

/** "R G B" channel string, e.g. for `rgb(var(--x) / <alpha-value>)` patterns. */
export function hexToRgbChannels(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  return `${r} ${g} ${b}`;
}

export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  if (s === 0) return { r: l * 255, g: l * 255, b: l * 255 };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hn = h / 360;
  return {
    r: hue2rgb(p, q, hn + 1 / 3) * 255,
    g: hue2rgb(p, q, hn) * 255,
    b: hue2rgb(p, q, hn - 1 / 3) * 255,
  };
}

/** Linear mix of two colours; `amount` = weight of `b` (0 → a, 1 → b). */
export function mix(a: string, b: string, amount: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const t = clamp(amount, 0, 1);
  return rgbToHex({
    r: ca.r + (cb.r - ca.r) * t,
    g: ca.g + (cb.g - ca.g) * t,
    b: ca.b + (cb.b - ca.b) * t,
  });
}

/** WCAG relative luminance (0–1). */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two opaque colours (1–21). */
export function contrastRatio(foreground: string, background: string): number {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

export function meetsContrast(foreground: string, background: string, ratio: number = WCAG.AA_TEXT): boolean {
  return contrastRatio(foreground, background) >= ratio;
}

/**
 * Shift the lightness of `foreground` (keeping hue and saturation) until it reaches `target`
 * contrast against every colour in `backgrounds`. Moves darker on light backgrounds and
 * lighter on dark ones. Returns the closest-to-original colour that passes.
 */
export function ensureContrast(
  foreground: string,
  backgrounds: string | readonly string[],
  target: number = WCAG.AA_TEXT,
): string {
  const bgs = typeof backgrounds === "string" ? [backgrounds] : backgrounds;
  const passes = (hex: string) => bgs.every((bg) => contrastRatio(hex, bg) >= target);
  if (passes(foreground)) return foreground.toUpperCase();
  const avgBgLum = bgs.reduce((sum, bg) => sum + relativeLuminance(bg), 0) / bgs.length;
  const direction = avgBgLum > 0.18 ? -1 : 1;
  const hsl = rgbToHsl(hexToRgb(foreground));
  for (let step = 1; step <= 100; step++) {
    const l = clamp(hsl.l + direction * step * 0.01, 0, 1);
    const candidate = rgbToHex(hslToRgb({ ...hsl, l }));
    if (passes(candidate)) return candidate;
  }
  return direction < 0 ? "#000000" : "#FFFFFF";
}

/** Pick whichever of the candidates has the highest contrast with `background`. */
export function bestForeground(background: string, candidates: readonly string[] = ["#FFFFFF", "#0B1020"]): string {
  let best = candidates[0] ?? "#000000";
  let bestRatio = 0;
  for (const c of candidates) {
    const ratio = contrastRatio(c, background);
    if (ratio > bestRatio) {
      best = c;
      bestRatio = ratio;
    }
  }
  return best;
}
