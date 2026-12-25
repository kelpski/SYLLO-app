import { describe, expect, it } from "vitest";
import { readBoundedFormData } from "./body";

function multipart(size: number, withLength = true): Request {
  const form = new FormData();
  form.append("kind", "screenshot");
  form.append("files[]", new Blob([new Uint8Array(size)], { type: "image/png" }), "a.png");
  const req = new Request("https://app.werloo.example/api/v1/imports", { method: "POST", body: form });
  if (withLength) return req;
  // Simulate a chunked upload (no Content-Length), as React Native can send.
  const headers = new Headers(req.headers);
  headers.delete("content-length");
  return new Request(req.url, { method: "POST", headers, body: req.body, duplex: "half" } as RequestInit);
}

describe("readBoundedFormData", () => {
  it("parses uploads within the limit", async () => {
    const form = await readBoundedFormData(multipart(1000), 10_000, "k");
    expect(form?.get("kind")).toBe("screenshot");
    expect((form?.get("files[]") as File).size).toBe(1000);
  });

  it("refuses by declared length and by streamed length", async () => {
    await expect(readBoundedFormData(new Request("https://x/", { method: "POST", headers: { "content-length": "999999", "content-type": "multipart/form-data; boundary=x" }, body: "x" }), 1000, "k")).rejects.toMatchObject({ code: "validation_failed" });
    await expect(readBoundedFormData(multipart(50_000, false), 10_000, "import.errors.tooLarge")).rejects.toMatchObject({ code: "validation_failed", details: { reason: "body_too_large", messageKey: "import.errors.tooLarge" } });
  });

  it("tells clients to switch to direct uploads when asked to", async () => {
    await expect(readBoundedFormData(multipart(50_000), 10_000, "import.errors.useDirectUpload", "use_direct_upload")).rejects.toMatchObject({ details: { reason: "use_direct_upload", messageKey: "import.errors.useDirectUpload", maxBytes: 10_000 } });
  });

  it("returns null for a body that is not multipart", async () => {
    expect(await readBoundedFormData(new Request("https://x/", { method: "POST", headers: { "content-type": "text/plain" }, body: "hello" }), 1000, "k")).toBeNull();
  });
});
