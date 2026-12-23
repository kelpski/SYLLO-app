import { describe, expect, it } from "vitest";
import { chunkPages, materialWithPageMarkers, normaliseText, pageNumbersOf, splitPlainTextPages } from "./chunking";

const sentence = (i: number) => `Teikums numur ${i} par fotosintēzi un hlorofilu.`;

describe("chunkPages", () => {
  it("keeps each chunk on exactly one page and numbers chunks in order", () => {
    const pages = [
      { pageNumber: 1, text: Array.from({ length: 60 }, (_, i) => sentence(i)).join(" ") },
      { pageNumber: 2, text: "Otrā lapa.\n\nĪss teksts." },
    ];
    const chunks = chunkPages(pages, { maxChars: 400, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
    expect(chunks.every((c) => c.content.length <= 400)).toBe(true);
    const page2 = chunks.filter((c) => c.pageNumber === 2);
    expect(page2).toHaveLength(1);
    expect(page2[0]!.content).toBe("Otrā lapa. Īss teksts.");
    // page-1 text never leaks into page 2
    expect(page2[0]!.content).not.toContain("Teikums");
    expect(pageNumbersOf(chunks)).toEqual([1, 2]);
  });

  it("repeats a short overlap from the previous chunk on the same page", () => {
    const text = Array.from({ length: 40 }, (_, i) => sentence(i)).join(" ");
    const [a, b] = chunkPages([{ pageNumber: 3, text }], { maxChars: 300, overlap: 60 });
    expect(a && b).toBeTruthy();
    const tailWords = a!.content.slice(-40).split(" ").slice(1).join(" ");
    expect(b!.content.startsWith(tailWords.split(" ")[0]!)).toBe(true);
  });

  it("skips empty pages and hard-splits very long words-runs", () => {
    const long = "a".repeat(50) + " " + "b".repeat(2000);
    const chunks = chunkPages(
      [
        { pageNumber: 1, text: "   \n\n " },
        { pageNumber: 2, text: long },
      ],
      { maxChars: 500, overlap: 0 },
    );
    expect(chunks.every((c) => c.pageNumber === 2)).toBe(true);
    expect(chunks.every((c) => c.content.length <= 500)).toBe(true);
    expect(chunks.map((c) => c.content).join("").replace(/\s/g, "")).toBe(long.replace(/\s/g, ""));
  });

  it("estimates tokens", () => {
    const [c] = chunkPages([{ pageNumber: 1, text: "abcd".repeat(25) }]);
    expect(c!.tokenCount).toBe(25);
  });
});

describe("text helpers", () => {
  it("normalises whitespace but keeps paragraphs", () => {
    expect(normaliseText("  a\t b \r\n\r\n\r\n c\u00ad d ")).toBe("a b\n\nc d");
  });
  it("splits plain text on form feeds, otherwise one unnumbered page", () => {
    expect(splitPlainTextPages("one\ftwo").map((p) => p.pageNumber)).toEqual([1, 2]);
    expect(splitPlainTextPages("no pages")).toEqual([{ pageNumber: null, text: "no pages" }]);
  });
  it("adds page markers for AI and truncates", () => {
    const res = materialWithPageMarkers([
      { pageNumber: 1, content: "Alpha" },
      { pageNumber: 1, content: "Beta" },
      { pageNumber: 2, content: "Gamma" },
    ]);
    expect(res.text).toBe("[page 1]\nAlpha Beta\n[page 2]\nGamma");
    expect(materialWithPageMarkers([{ pageNumber: 1, content: "x".repeat(50) }], 20).truncated).toBe(true);
  });
});
