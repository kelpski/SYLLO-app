import { describe, expect, it } from "vitest";
import { errorMessage } from "../src";

describe("errorMessage", () => {
  it("uses the message of an Error (including subclasses)", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage(new TypeError("bad type"))).toBe("bad type");
  });

  it("stringifies anything else", () => {
    expect(errorMessage("plain")).toBe("plain");
    expect(errorMessage(404)).toBe("404");
    expect(errorMessage(null)).toBe("null");
    expect(errorMessage(undefined)).toBe("undefined");
    expect(errorMessage({ code: "x" })).toBe("[object Object]");
  });
});
