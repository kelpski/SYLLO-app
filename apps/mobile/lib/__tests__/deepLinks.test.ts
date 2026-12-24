import { describe, expect, it } from "vitest";

import { safeAppPath } from "../deepLinks";

describe("deep-link sanitising", () => {
  it("keeps in-app links", () => {
    expect(safeAppPath("syllo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("/focus?taskId=1")).toBe("/focus?taskId=1");
    expect(safeAppPath("syllo://auth/callback?code=x&next=reset")).toBe("/auth/callback?code=x&next=reset");
  });
  it("rejects external sites and redirect tricks", () => {
    for (const bad of ["https://evil.example", "//evil.example", "syllo:///a/..//evil.example", "/a/..//evil.example", "javascript:alert(1)", "/\\evil.example", "syllo://%2F%2Fevil.example", 42, null]) {
      expect(safeAppPath(bad)).toBe("/");
    }
  });
});

describe("premium placeholder link", () => {
  it("routes widget taps to the paywall", () => {
    expect(safeAppPath("syllo://paywall")).toBe("/paywall");
  });
});
