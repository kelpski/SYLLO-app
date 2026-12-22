import { describe, expect, it } from "vitest";
import { SUBJECT_BASE_COLORS } from "@syllo/design-tokens";
import { defaultAppearance, hexToColorKey, normalizeIconName } from "./appearance";

describe("subject appearance", () => {
  it("round-trips palette colours and maps other hexes to the nearest key", () => {
    expect(hexToColorKey(SUBJECT_BASE_COLORS.teal)).toBe("teal");
    expect(hexToColorKey("#4F6BFF")).toBe("blue");
    expect(hexToColorKey(null, "Matemātika")).toBe("indigo");
  });
  it("normalises seed icon names", () => {
    expect(normalizeIconName("flask-conical")).toBe("FlaskConical");
    expect(normalizeIconName("sigma")).toBe("Sigma");
  });
  it("suggests appearance from presets", () => {
    expect(defaultAppearance("Bioloģija")).toEqual({ color: SUBJECT_BASE_COLORS.green, icon: "Dna" });
  });
});
