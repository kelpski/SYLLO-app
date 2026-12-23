import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { flattenKeys, messages } from "@syllo/i18n";
import { describe, expect, it } from "vitest";

import { en, lv } from "../mobileCatalog";
import { translate } from "../translate";

const ROOT = join(__dirname, "../../..");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (f === "node_modules" || f.startsWith(".") || f === "__tests__") return [];
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

describe("translations", () => {
  const shared = new Set(flattenKeys(messages.en));
  const mobile = new Set(Object.keys(en));
  const src = ["app", "components", "lib"].flatMap((d) => files(join(ROOT, d))).map((f) => readFileSync(f, "utf8")).join("\n");
  const literal = [...src.matchAll(/\bt[m]?\(\s*["']([a-zA-Z][a-zA-Z0-9_.]+)["']/g)].map((m) => m[1]!);

  it("every literal key used by the app exists (mobile or shared catalogue)", () => {
    const missing = [...new Set(literal)].filter((k) => !mobile.has(k) && !shared.has(k));
    expect(missing).toEqual([]);
  });

  it("mobile catalogue has Latvian for every English key", () => {
    expect(Object.keys(lv).sort()).toEqual(Object.keys(en).sort());
  });

  it("resolves mobile keys first, then the shared ICU catalogue", () => {
    expect(translate("lv", "mobile.home.startStudying")).toBe("Sākt mācīties");
    expect(translate("lv", "common.count.tasks", { count: 21 })).toBe("21 uzdevums");
    expect(translate("en", "priority.levels.high")).toBe("High");
    expect(translate("en", "no.such.key")).toBe("no.such.key");
  });
});
