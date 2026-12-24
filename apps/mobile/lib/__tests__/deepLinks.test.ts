import { describe, expect, it } from "vitest";

import { safeAppPath } from "../deepLinks";

describe("deep-link sanitising", () => {
  it("keeps in-app links", () => {
    expect(safeAppPath("zerrlo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("/focus?taskId=1")).toBe("/focus?taskId=1");
    expect(safeAppPath("zerrlo://auth/callback?code=x&next=reset")).toBe("/auth/callback?code=x&next=reset");
  });
  it("rejects external sites and redirect tricks", () => {
    for (const bad of ["https://evil.example", "//evil.example", "zerrlo:///a/..//evil.example", "/a/..//evil.example", "javascript:alert(1)", "/\\evil.example", "zerrlo://%2F%2Fevil.example", 42, null]) {
      expect(safeAppPath(bad)).toBe("/");
    }
  });
});

describe("premium placeholder link", () => {
  it("routes widget taps to the paywall", () => {
    expect(safeAppPath("zerrlo://paywall")).toBe("/paywall");
  });
});

describe("legacy scheme", () => {
  it("maps old syllo:// links to the same in-app paths", () => {
    expect(safeAppPath("syllo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("zerrlo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("syllo://auth/callback?code=x")).toBe("/auth/callback?code=x");
  });
});
