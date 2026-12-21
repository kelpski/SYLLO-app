// @vitest-environment node
import tailwind from "@tailwindcss/postcss";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const entry = fileURLToPath(new URL("./fixtures/app.css", import.meta.url));

describe("styles.css with Tailwind v4", () => {
  it("compiles and generates token-backed utilities used by components", async () => {
    const result = await postcss([tailwind({ base: fileURLToPath(new URL("./fixtures", import.meta.url)) })]).process(
      readFileSync(entry, "utf8"),
      { from: entry },
    );
    const css = result.css;
    // Tokens are present.
    expect(css).toContain("--syllo-primary: #635BFF");
    // Utilities from component sources (via @source in styles.css) resolve to theme variables.
    expect(css).toMatch(/\.bg-primary\s*\{[^}]*var\(--syllo-primary\)/);
    expect(css).toMatch(/\.text-foreground-secondary\s*\{[^}]*var\(--syllo-foreground-secondary\)/);
    expect(css).toMatch(/\.rounded-card\s*\{[^}]*18px|\.rounded-card\s*\{[^}]*var\(--radius-card\)/);
    expect(css).toMatch(/\.text-h4\s*\{/);
    expect(css).toMatch(/\.shadow-card\s*\{/);
    expect(css).toContain("syllo-ai-pulse");
    // Only reachable through `@source` inside styles.css (base is the fixtures folder).
    expect(css).toMatch(/\.bg-urgent-soft\s*\{/);
    expect(css).toMatch(/\.bg-\\\(--subject-soft\\\)/);
    // Dark variant targets the class / data-theme selector.
    expect(css).toContain('[data-theme="dark"]');
  }, 30_000);
});
