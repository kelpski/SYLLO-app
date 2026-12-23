import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractOfficePages } from "./office";

/** Builds a minimal ZIP (deflate) in memory, like the containers of .docx / .pptx files. */
function zip(files: Record<string, string>): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBuf = Buffer.from(name);
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(Buffer.byteLength(text), 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(Buffer.byteLength(text), 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

describe("Office text reader", () => {
  it("reads slides of a .pptx in slide order with slide numbers as pages", () => {
    const slide = (title: string, body: string) =>
      `<p:sld><a:p><a:r><a:t>${title}</a:t></a:r></a:p><a:p><a:r><a:t>${body}</a:t></a:r><a:r><a:t xml:space="preserve"> &amp; more</a:t></a:r></a:p></p:sld>`;
    const pages = extractOfficePages(
      zip({ "ppt/slides/slide10.xml": slide("Ten", "Last"), "ppt/slides/slide2.xml": slide("Šūna", "Kodols"), "ppt/presentation.xml": "<x/>" }),
      "pptx",
    );
    expect(pages).toEqual([
      { pageNumber: 2, text: "Šūna\n\nKodols & more" },
      { pageNumber: 10, text: "Ten\n\nLast & more" },
    ]);
  });

  it("reads a .docx and splits on explicit page breaks", () => {
    const xml =
      '<w:document><w:body><w:p><w:r><w:t>Ievads</w:t></w:r></w:p><w:p><w:r><w:t>A &lt; B</w:t></w:r></w:p>' +
      '<w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p><w:r><w:t>Otrā lapa</w:t></w:r></w:p></w:body></w:document>';
    expect(extractOfficePages(zip({ "word/document.xml": xml }), "docx")).toEqual([
      { pageNumber: 1, text: "Ievads\n\nA < B" },
      { pageNumber: 2, text: "Otrā lapa" },
    ]);
    const single = extractOfficePages(zip({ "word/document.xml": "<w:p><w:r><w:t>Tikai teksts</w:t></w:r></w:p>" }), "docx");
    expect(single).toEqual([{ pageNumber: null, text: "Tikai teksts" }]);
  });

  it("rejects files that are not ZIP archives", () => {
    expect(() => extractOfficePages(new TextEncoder().encode("not a zip at all, definitely not"), "docx")).toThrow();
    expect(extractOfficePages(zip({ "other.xml": "<x/>" }), "docx")).toEqual([]);
  });
});
