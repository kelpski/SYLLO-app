import { describe, expect, it } from "vitest";
import { documentStoragePath, materialTypeOf, parseTags, resolveFileType, sanitiseFileName, sniffMatches, userTags, validateUpload, withMaterialType } from "./files";

describe("upload validation", () => {
  it("accepts supported types and resolves markdown by extension", () => {
    expect(validateUpload({ name: "notes.pdf", type: "application/pdf", size: 1000 })).toMatchObject({ ok: true });
    expect(resolveFileType({ name: "summary.md", type: "" })?.kind).toBe("text");
    expect(validateUpload({ name: "virus.exe", type: "application/x-msdownload", size: 10 })).toEqual({ ok: false, error: "type" });
    expect(validateUpload({ name: "big.pdf", type: "application/pdf", size: 51 * 1024 * 1024 })).toEqual({ ok: false, error: "size" });
    expect(validateUpload({ name: "e.txt", type: "text/plain", size: 0 })).toEqual({ ok: false, error: "empty" });
  });

  it("builds owner-prefixed, safe storage paths", () => {
    expect(sanitiseFileName("Ķīmija – 3. nodaļa!.PDF")).toBe("Kimija-3-nodala.pdf");
    expect(documentStoragePath("u1", "d1", "../../x.pdf")).toBe("u1/d1/x.pdf");
  });

  it("sniffs magic bytes", () => {
    const pdf = resolveFileType({ name: "a.pdf", type: "application/pdf" })!;
    expect(sniffMatches(pdf, new TextEncoder().encode("%PDF-1.7"))).toBe(true);
    expect(sniffMatches(pdf, new TextEncoder().encode("<html>"))).toBe(false);
    const txt = resolveFileType({ name: "a.txt", type: "text/plain" })!;
    expect(sniffMatches(txt, new Uint8Array([65, 0, 66]))).toBe(false);
  });

  it("keeps the material type as a hidden system tag", () => {
    const tags = withMaterialType(parseTags("formulas, Formulas, chapter 3, type:hack"), "worksheet");
    expect(tags).toEqual(["type:worksheet", "formulas", "chapter 3"]);
    expect(materialTypeOf(tags)).toBe("worksheet");
    expect(userTags(tags)).toEqual(["formulas", "chapter 3"]);
  });
});
