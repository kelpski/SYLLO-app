// @vitest-environment node
import { PRIORITY_LEVEL_KEYS, SUBJECT_COLOR_KEYS } from "@syllo/design-tokens";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const TOKENS = fileURLToPath(new URL("../../design-tokens/tokens.css", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

/** Custom properties declared as real variables (not only inside `@theme inline`, which Tailwind never emits as variables). */
function declaredIn(css: string): Set<string> {
  const withoutInline = css.replace(/@theme inline\s*\{[^}]*\}/g, "");
  return new Set([...withoutInline.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]!));
}

/** Expand runtime templates such as `--color-subject-${key}-soft`. */
function expand(name: string): string[] {
  if (!name.includes("${")) return [name];
  if (/--color-subject-\$\{[^}]+\}/.test(name)) return SUBJECT_COLOR_KEYS.map((k) => name.replace(/\$\{[^}]+\}/, k));
  if (/--color-priority-\$\{[^}]+\}/.test(name)) return PRIORITY_LEVEL_KEYS.map((k) => name.replace(/\$\{[^}]+\}/, k));
  throw new Error(`Unhandled CSS variable template: ${name}`);
}

describe("CSS variables referenced by @syllo/ui", () => {
  const files = walk(SRC);
  const sources = files.map((f) => readFileSync(f, "utf8")).join("\n");
  const defined = new Set([...declaredIn(readFileSync(TOKENS, "utf8")), ...declaredIn(sources)]);
  // Variables set inline by components (style={{ "--subject": … }}).
  for (const m of sources.matchAll(/["'](--[a-z0-9-]+)["']\s*:/gi)) defined.add(m[1]!);

  const referenced = new Set<string>();
  for (const m of sources.matchAll(/var\((--[a-z0-9-]+(?:\$\{[^}]+\}[a-z0-9-]*)*)/gi)) for (const n of expand(m[1]!)) referenced.add(n);
  // Tailwind v4 shorthand `bg-(--x)` / `origin-(--x)`.
  for (const m of sources.matchAll(/-\((--[a-z0-9-]+)\)/gi)) referenced.add(m[1]!);

  const external = (name: string) => name.startsWith("--radix-") || name.startsWith("--tw-");

  it("finds the runtime subject/priority references", () => {
    expect(referenced.has("--color-subject-teal-soft")).toBe(true);
    expect(referenced.has("--color-priority-critical-text")).toBe(true);
  });

  it("every referenced variable is defined in tokens.css (or by ui itself)", () => {
    const missing = [...referenced].filter((n) => !external(n) && !defined.has(n)).sort();
    expect(missing).toEqual([]);
  });
});
