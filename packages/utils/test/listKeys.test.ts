import { describe, expect, it } from "vitest";
import { contentKeys, withContentKeys } from "../src";

describe("contentKeys", () => {
  it("uses the content as the key", () => {
    expect(contentKeys(["a", "b"])).toEqual(["a", "b"]);
  });

  it("keeps repeated values unique", () => {
    const keys = contentKeys(["x", "y", "x", "x"]);
    expect(keys).toEqual(["x", "y", "x#1", "x#2"]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("supports a custom text projection", () => {
    expect(contentKeys([{ q: "1" }, { q: "1" }], (i) => i.q)).toEqual(["1", "1#1"]);
  });

  it("does not collide with content that looks like a counter", () => {
    const keys = contentKeys(["x#1", "x", "x"]);
    expect(new Set(keys).size).toBe(3);
  });
});

describe("withContentKeys", () => {
  it("pairs items with their keys", () => {
    expect(withContentKeys(["a", "a"])).toEqual([
      { key: "a", item: "a" },
      { key: "a#1", item: "a" },
    ]);
  });
});
