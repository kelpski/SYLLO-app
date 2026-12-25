import { describe, expect, it } from "vitest";

import { safeAppPath } from "../deepLinks";

describe("deep-link sanitising", () => {
  it("keeps in-app links", () => {
    expect(safeAppPath("werloo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("werloo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("/focus?taskId=1")).toBe("/focus?taskId=1");
    expect(safeAppPath("werloo://auth/callback?code=x&next=reset")).toBe("/auth/callback?code=x&next=reset");
  });
  it("rejects external sites and redirect tricks", () => {
    for (const bad of ["https://evil.example", "//evil.example", "werloo:///a/..//evil.example", "/a/..//evil.example", "javascript:alert(1)", "/\\evil.example", "werloo://%2F%2Fevil.example", 42, null]) {
      expect(safeAppPath(bad)).toBe("/");
    }
  });
});

describe("premium placeholder link", () => {
  it("routes widget taps to the paywall", () => {
    expect(safeAppPath("werloo://paywall")).toBe("/paywall");
  });
});

describe("legacy schemes", () => {
  it("maps old syllo:// links to the same in-app paths", () => {
    expect(safeAppPath("syllo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("zerrlo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("werloo://tasks/abc")).toBe("/tasks/abc");
    expect(safeAppPath("syllo://auth/callback?code=x")).toBe("/auth/callback?code=x");
  });
});
