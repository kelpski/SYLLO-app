import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  ensureContrast,
  hexToRgb,
  mix,
  PRIORITY_LEVEL_KEYS,
  priorityColors,
  relativeLuminance,
  rgbToHex,
  SUBJECT_COLOR_KEYS,
  subjectColors,
  TEXT_CONTRAST_PAIRS,
  themes,
  UI_CONTRAST_PAIRS,
  WCAG,
  type ThemeName,
} from "../src";

const THEMES: ThemeName[] = ["light", "dark"];

describe("contrast utilities", () => {
  it("computes known WCAG ratios", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    // Reference value from the WCAG contrast checker.
    expect(contrastRatio("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
  });

  it("parses and formats hex", () => {
    expect(hexToRgb("#fff")).toEqual({ r: 255, g: 255, b: 255 });
    expect(rgbToHex({ r: 99, g: 91, b: 255 })).toBe("#635BFF");
    expect(() => hexToRgb("nope")).toThrow();
    expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080");
  });

  it("ensureContrast reaches the target and keeps passing colours unchanged", () => {
    expect(ensureContrast("#111827", "#FFFFFF")).toBe("#111827");
    const fixed = ensureContrast("#36D399", ["#FFFFFF", "#F7F8FC"]);
    expect(contrastRatio(fixed, "#FFFFFF")).toBeGreaterThanOrEqual(WCAG.AA_TEXT);
    expect(contrastRatio(fixed, "#F7F8FC")).toBeGreaterThanOrEqual(WCAG.AA_TEXT);
    const lighter = ensureContrast("#635BFF", "#0B1020");
    expect(contrastRatio(lighter, "#0B1020")).toBeGreaterThanOrEqual(WCAG.AA_TEXT);
  });
});

describe.each(THEMES)("%s theme", (theme) => {
  const t = themes[theme];

  it.each(TEXT_CONTRAST_PAIRS.map(([fg, bg, min]) => [fg, bg, min] as const))(
    "%s on %s meets %s:1",
    (fg, bg, min) => {
      expect(contrastRatio(t[fg], t[bg])).toBeGreaterThanOrEqual(min);
    },
  );

  it.each(UI_CONTRAST_PAIRS.map(([fg, bg, min]) => [fg, bg, min] as const))("%s on %s meets %s:1 (UI)", (fg, bg, min) => {
    expect(contrastRatio(t[fg], t[bg])).toBeGreaterThanOrEqual(min);
  });

  it("subject colours are readable", () => {
    for (const key of SUBJECT_COLOR_KEYS) {
      const v = subjectColors[key][theme];
      expect(contrastRatio(v.text, v.soft), `${key} text/soft`).toBeGreaterThanOrEqual(WCAG.AA_TEXT);
      expect(contrastRatio(v.text, t.card), `${key} text/card`).toBeGreaterThanOrEqual(WCAG.AA_TEXT);
      expect(contrastRatio(v.onSolid, v.solid), `${key} onSolid/solid`).toBeGreaterThanOrEqual(WCAG.AA_LARGE);
    }
  });

  it("priority colours are readable", () => {
    for (const level of PRIORITY_LEVEL_KEYS) {
      const v = priorityColors[theme][level];
      expect(contrastRatio(v.text, v.soft), `${level} text/soft`).toBeGreaterThanOrEqual(WCAG.AA_TEXT);
      expect(contrastRatio(v.text, t.card), `${level} text/card`).toBeGreaterThanOrEqual(WCAG.AA_TEXT);
      expect(contrastRatio(v.onSolid, v.solid), `${level} onSolid/solid`).toBeGreaterThanOrEqual(WCAG.AA_TEXT);
    }
  });
});

describe("brand values are preserved", () => {
  it("keeps primary, surfaces and text colours from the brand book", () => {
    expect(themes.light.primary).toBe("#635BFF");
    expect(themes.light.primaryHover).toBe("#5148E5");
    expect(themes.dark.background).toBe("#0B1020");
    expect(themes.dark.card).toBe("#151C31");
    expect(themes.dark.foregroundSecondary).toBe("#A0ABC3");
    expect(themes.light.background).toBe("#F7F8FC");
    expect(themes.light.foreground).toBe("#111827");
  });
});
