import { describe, expect, it } from "vitest";
import { contentHash, findDuplicate, normalizeTaskText, sha256Hex, textSimilarity } from "../src";

describe("sha256", () => {
  it("matches FIPS test vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    expect(sha256Hex("a".repeat(1000))).toBe("41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
  });
  it("encodes UTF-8 (Latvian letters, emoji)", () => {
    expect(sha256Hex("Matemātika 📘 ķīmija")).toBe("9499e10cb681dbf712cc2ff1418078e8bc2a159be63caa299771a767c2173eca");
    expect(sha256Hex("Matemātika")).not.toBe(sha256Hex("Matematika"));
  });
});

describe("normalisation & similarity", () => {
  it("normalises Latvian text for comparison only", () => {
    expect(normalizeTaskText("Matemātika: 5. un 6. uzdevums, 42. lpp.")).toBe("matematika 5 6 uzd 42 lpp");
    expect(normalizeTaskText("Ex. 5–7, page 42")).toBe("uzd 5 6 7 lpp 42");
    expect(normalizeTaskText("  Izlasīt   NODAĻU!!! ")).toBe("izlasit nodalu");
  });
  it("similar texts score high, different exercise numbers score low", () => {
    expect(textSimilarity("5. un 6. uzdevums 42. lpp", "uzd. 5, 6 (42. lappuse)")).toBeGreaterThan(0.8);
    expect(textSimilarity("5. uzdevums", "6. uzdevums")).toBeLessThan(0.5);
    expect(textSimilarity("Esejas melnraksts", "Laboratorijas darbs")).toBeLessThan(0.3);
  });
});

describe("findDuplicate", () => {
  const existing = [
    { id: "t1", title: "Matemātika 5. un 6. uzdevums", subjectId: "math", dueDate: "2026-12-22" },
    { id: "t2", title: "Bioloģijas tests", subjectId: "bio", dueDate: "2026-12-28", source: "eklase", sourceExternalId: "x-9" },
  ];
  it("detects re-imported homework with different formatting", () => {
    const r = findDuplicate({ title: "matematika 5., 6. uzd.", subjectId: "math", dueDate: "2026-12-22" }, existing);
    expect(r.isDuplicate).toBe(true);
    expect(r.matchedTaskId).toBe("t1");
    expect(r.reason?.key).toBe("duplicate.reason.sameSubjectAndDate");
  });
  it("same source id is a definite duplicate", () => {
    const r = findDuplicate({ title: "Something else", source: "eklase", sourceExternalId: "x-9" }, existing);
    expect(r).toMatchObject({ isDuplicate: true, score: 1, matchedTaskId: "t2", reason: { key: "duplicate.reason.sameSource", params: {} } });
  });
  it("identical content hash is a definite duplicate", () => {
    const h = contentHash({ title: "Tests", subjectId: "bio", dueDate: "2026-12-28" });
    expect(h).toBe(contentHash({ title: "  TESTS ", subjectId: "bio", dueDate: "2026-12-28" }));
    const r = findDuplicate({ title: "x", contentHash: h }, [{ id: "z", title: "y", contentHash: h }]);
    expect(r.reason?.key).toBe("duplicate.reason.identicalContent");
  });
  it("different subject or different exercises are not duplicates", () => {
    expect(findDuplicate({ title: "Matemātika 5. un 6. uzdevums", subjectId: "phys", dueDate: "2026-12-22" }, existing).isDuplicate).toBe(false);
    expect(findDuplicate({ title: "Matemātika 7. un 8. uzdevums", subjectId: "math", dueDate: "2026-12-22" }, existing).isDuplicate).toBe(false);
    expect(findDuplicate({ title: "x" }, [])).toEqual({ isDuplicate: false, score: 0, matchedTaskId: null, reason: null });
  });
});
