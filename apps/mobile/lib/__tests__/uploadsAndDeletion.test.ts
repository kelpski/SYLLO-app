import { describe, expect, it } from "vitest";

import { parseDeletionResult, storeLabel } from "../accountFlags";
import { base64ByteLength, DIRECT_UPLOAD_THRESHOLD, importKindForStaged, isUseDirectUpload, parseTicket, shouldUseDirectUpload } from "../uploads/plan";

describe("direct upload plan", () => {
  it("switches to direct upload above 3.5 MB", () => {
    expect(shouldUseDirectUpload(DIRECT_UPLOAD_THRESHOLD)).toBe(false);
    expect(shouldUseDirectUpload(DIRECT_UPLOAD_THRESHOLD + 1)).toBe(true);
  });
  it("recognises the use_direct_upload 422 only", () => {
    expect(isUseDirectUpload({ status: 422, details: { reason: "use_direct_upload", maxBytes: 4259840 } })).toBe(true);
    expect(isUseDirectUpload({ status: 422, details: { reason: "file_too_large" } })).toBe(false);
    expect(isUseDirectUpload({ status: 413, details: { reason: "use_direct_upload" } })).toBe(false);
    expect(isUseDirectUpload(null)).toBe(false);
  });
  it("measures base64 payloads", () => {
    expect(base64ByteLength("aGVsbG8=")).toBe(5);
    expect(base64ByteLength("data:image/png;base64,aGk=")).toBe(2);
  });
  it("parses the ticket envelope and rejects incomplete ones", () => {
    const t = parseTicket({ data: { bucket: "imports", path: "u/import/x.jpg", storagePath: "imports/u/import/x.jpg", token: "tok", signedUrl: "https://s", contentType: "image/jpeg", maxBytes: 20971520, expiresAt: "2026-12-24T12:00:00.000Z" } });
    expect(t.storagePath).toBe("imports/u/import/x.jpg");
    expect(() => parseTicket({ data: { bucket: "imports" } })).toThrow();
  });
  it("maps shared files to a server import kind", () => {
    expect(importKindForStaged("share", ["application/pdf"])).toBe("pdf");
    expect(importKindForStaged("share", ["image/png"])).toBe("screenshot");
    expect(importKindForStaged("timetable", ["image/png"])).toBe("timetable");
  });
});

describe("account deletion response", () => {
  it("reads the final contract", () => {
    const r = parseDeletionResult({ deleted: true, storageObjectsRemoved: 3, storeSubscription: { active: true, stores: ["app_store", "bogus"], renewsAt: "2027-01-01T00:00:00Z" }, revenueCat: "deleted" });
    expect(r).toEqual({ deleted: true, storageObjectsRemoved: 3, storeSubscription: { active: true, stores: ["app_store"], renewsAt: "2027-01-01T00:00:00Z" }, revenueCat: "deleted" });
  });
  it("defaults safely on a partial body", () => {
    expect(parseDeletionResult(null).storeSubscription.active).toBe(false);
    expect(parseDeletionResult({ revenueCat: "weird" }).revenueCat).toBeNull();
  });
  it("names the right store", () => {
    expect(storeLabel(["play_store"], "ios")).toBe("Google Play");
    expect(storeLabel(["app_store"], "android")).toBe("App Store");
    expect(storeLabel([], "ios")).toBe("App Store");
  });
});
