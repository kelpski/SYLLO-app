import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  generateTokensCss,
  nativeCssVariables,
  nativewindPreset,
  nativeThemes,
  PRIORITY_LEVEL_KEYS,
  SUBJECT_COLOR_KEYS,
  tailwindColorMap,
  themes,
} from "../src";

const TOKENS_PATH = fileURLToPath(new URL("../tokens.css", import.meta.url));

describe("tokens.css", () => {
  const css = generateTokensCss();

  if (process.env.UPDATE_TOKENS === "1") {
    writeFileSync(TOKENS_PATH, css);
  }

  it("committed tokens.css is up to date (run `pnpm --filter @syllo/design-tokens generate`)", () => {
    expect(readFileSync(TOKENS_PATH, "utf8")).toBe(css);
  });

  it("is deterministic", () => {
    expect(generateTokensCss()).toBe(css);
  });

  it("contains light, dark, system and Tailwind theme blocks", () => {
    expect(css).toContain(":root,");
    expect(css).toContain('.dark,\n[data-theme="dark"] {');
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain("@theme inline {");
    expect(css).toContain("@custom-variant dark");
    expect(css).toContain(`--syllo-primary: ${themes.light.primary};`);
    expect(css).toContain(`--syllo-background: ${themes.dark.background};`);
    expect(css).toContain("--color-primary: var(--syllo-primary);");
    expect(css).toContain("--color-subject-indigo-soft: var(--syllo-subject-indigo-soft);");
    expect(css).toContain("--text-h1: 2rem;");
    expect(css).toContain("--radius-card: 18px;");
  });

  it("every Tailwind colour refers to a variable defined for both themes", () => {
    const lightBlock = css.slice(0, css.indexOf(".dark,"));
    const darkBlock = css.slice(css.indexOf(".dark,"), css.indexOf("@media"));
    for (const value of Object.values(tailwindColorMap())) {
      const name = /var\((--[a-z0-9-]+)\)/.exec(value)?.[1];
      expect(name).toBeTruthy();
      expect(lightBlock).toContain(`${name}:`);
      expect(darkBlock).toContain(`${name}:`);
    }
  });
});

describe("runtime aliases", () => {
  const css = generateTokensCss();
  const blocks = {
    light: css.slice(css.indexOf(":root,"), css.indexOf(".dark,")),
    dark: css.slice(css.indexOf(".dark,"), css.indexOf("@media")),
    system: css.slice(css.indexOf("@media"), css.indexOf("@custom-variant")),
  };

  it.each(Object.keys(blocks) as (keyof typeof blocks)[])("%s block declares every --color-* and --shadow-* alias", (name) => {
    const block = blocks[name];
    for (const colorName of Object.keys(tailwindColorMap())) expect(block, colorName).toContain(`--color-${colorName}: var(`);
    expect(block).toContain("--shadow-card: var(--syllo-shadow-card);");
    for (const key of SUBJECT_COLOR_KEYS) {
      for (const suffix of ["", "-fg", "-soft", "-text", "-border"]) expect(block).toContain(`--color-subject-${key}${suffix}: var(`);
    }
    for (const level of PRIORITY_LEVEL_KEYS) {
      for (const suffix of ["", "-fg", "-soft", "-text"]) expect(block).toContain(`--color-priority-${level}${suffix}: var(`);
    }
  });
});

describe("native adapters", () => {
  it("covers the same --color-* names as web (excluding rgba roles)", () => {
    for (const theme of ["light", "dark"] as const) {
      const vars = nativeCssVariables[theme];
      for (const key of SUBJECT_COLOR_KEYS) {
        for (const suffix of ["", "-fg", "-soft", "-text", "-border"]) expect(vars[`--color-subject-${key}${suffix}`], key + suffix).toMatch(/^\d+ \d+ \d+$/);
      }
      for (const level of PRIORITY_LEVEL_KEYS) {
        for (const suffix of ["", "-fg", "-soft", "-text"]) expect(vars[`--color-priority-${level}${suffix}`]).toMatch(/^\d+ \d+ \d+$/);
      }
      const rgbaRoles = new Set(["overlay", "selection"]);
      for (const name of Object.keys(tailwindColorMap())) if (!rgbaRoles.has(name)) expect(vars[`--color-${name}`], name).toBeTruthy();
    }
    expect(nativeCssVariables.light["--color-primary"]).toBe("99 91 255");
    expect(nativeCssVariables.dark["--color-subject-teal"]).not.toBe(nativeCssVariables.light["--color-subject-teal"]);
  });

  it("exposes matching channel variables for both themes", () => {
    expect(Object.keys(nativeCssVariables.light)).toEqual(Object.keys(nativeCssVariables.dark));
    expect(nativeCssVariables.light["--syllo-primary"]).toBe("99 91 255");
    expect(nativeCssVariables.dark["--syllo-background"]).toBe("11 16 32");
  });

  it("preset colours only reference defined variables", () => {
    const defined = new Set(Object.keys(nativeCssVariables.light));
    const walk = (obj: Record<string, unknown>) => {
      for (const value of Object.values(obj)) {
        if (typeof value === "string") {
          const name = /var\((--[a-z0-9-]+)\)/.exec(value)?.[1];
          if (name) expect(defined.has(name), name).toBe(true);
        } else if (value && typeof value === "object") walk(value as Record<string, unknown>);
      }
    };
    walk(nativewindPreset.theme.extend.colors);
    expect(nativewindPreset.theme.extend.borderRadius.card).toBe("18px");
    expect(nativeThemes.dark.card).toBe("#151C31");
  });
});
