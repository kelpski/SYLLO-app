import { describe, expect, it } from "vitest";
import { decodeInlineImages } from "../src/ai/chat";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(32).fill(0)]).toString("base64");

describe("inline chat images", () => {
  it("accepts a real PNG (with or without a data: prefix)", () => {
    expect(decodeInlineImages([{ mimeType: "image/png", data: png }])[0]!.mimeType).toBe("image/png");
    expect(decodeInlineImages([{ mimeType: "image/png", data: `data:image/png;base64,${png}` }])).toHaveLength(1);
  });
  it("rejects a type that does not match the bytes", () => {
    expect(() => decodeInlineImages([{ mimeType: "image/jpeg", data: png }])).toThrow();
    expect(() => decodeInlineImages([{ mimeType: "application/pdf", data: png }])).toThrow();
  });
  it("rejects oversized and too many images", () => {
    expect(() => decodeInlineImages([{ mimeType: "image/png", data: "A".repeat(14_500_000) }])).toThrow();
    expect(() => decodeInlineImages(new Array(5).fill({ mimeType: "image/png", data: png }))).toThrow();
  });
});
