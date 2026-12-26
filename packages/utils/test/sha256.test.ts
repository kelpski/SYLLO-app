import { describe, expect, it } from "vitest";
import { sha256Hex } from "../src";

describe("sha256", () => {
  it("matches FIPS test vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    expect(sha256Hex("a".repeat(1000))).toBe("41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
  });
  it("encodes UTF-8 (Latvian letters, emoji, lone surrogates as U+FFFD)", () => {
    expect(sha256Hex("Matemātika 📘 ķīmija")).toBe("9499e10cb681dbf712cc2ff1418078e8bc2a159be63caa299771a767c2173eca");
    expect(sha256Hex("Matemātika")).not.toBe(sha256Hex("Matematika"));
    expect(sha256Hex("a\ud800b")).toBe(sha256Hex("a\ufffdb"));
  });
});
