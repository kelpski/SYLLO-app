import { describe, expect, it } from "vitest";
import { safeNextPath, DEFAULT_AFTER_SIGN_IN_PATH as D } from "../src";

describe("safeNextPath", () => {
  it.each([
    ["/calendar", "/calendar"],
    ["/assignments?view=week#today", "/assignments?view=week#today"],
    ["/settings/account", "/settings/account"],
    ["/a/../calendar", "/calendar"],
  ])("keeps same-origin path %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    [undefined],
    [null],
    [""],
    ["calendar"],
    ["https://evil.example/x"],
    ["//evil.example"],
    ["/\\evil.example"],
    ["/%2F%2Fevil.example"],
    ["/%5Cevil.example"],
    ["javascript:alert(1)"],
    ["/ok\nSet-Cookie: x"],
    ["/auth/callback?next=/x"],
    ["/api/v1/me"],
    ["/sign-in"],
    ["/" + "a".repeat(3000)],
    ["/%E0%A4%A"],
    // Dot segments that normalise to a protocol-relative URL (security review 2026-12).
    ["/foo/..//evil.example"],
    ["/.//evil.example"],
    ["/%2e%2e//evil.example"],
    ["/x/%2e%2e//evil.example/path?q=1"],
  ])("rejects %s", (input) => {
    expect(safeNextPath(input)).toBe(D);
  });

  it("supports a custom fallback", () => {
    expect(safeNextPath("//x", "/onboarding")).toBe("/onboarding");
  });
});
