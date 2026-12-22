import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SUBJECT_COLOR_KEYS, PRIORITY_LEVEL_KEYS } from "@syllo/design-tokens";

describe("runtime-colors.css", () => {
  const css = readFileSync(new URL("../app/runtime-colors.css", import.meta.url), "utf8");
  it("declares every subject and priority colour used dynamically", () => {
    for (const key of SUBJECT_COLOR_KEYS) for (const s of ["", "-fg", "-soft", "-text", "-border"]) expect(css).toContain(`--color-subject-${key}${s}:`);
    for (const level of PRIORITY_LEVEL_KEYS) for (const s of ["", "-fg", "-soft", "-text"]) expect(css).toContain(`--color-priority-${level}${s}:`);
  });
});
