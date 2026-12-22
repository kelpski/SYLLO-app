import { describe, expect, it } from "vitest";
import { EklaseProvider, loadEklaseConfig, PlannedSchoolProvider } from "../src/eklase";
import { IntegrationUnavailableError } from "../src/errors";
import { getIntegrationCatalog } from "../src/registry";
import { detectScheduleChanges } from "../src/schoolChanges";
import type { OAuthTokens, SchoolLesson } from "../src/types";
import { sniffMimeType, validateImportFiles, validateImportText } from "../src/manual";
import { mockFetch } from "./fetchMock";

const tokens: OAuthTokens = { accessToken: "a", refreshToken: null, expiresAt: null, scope: null, tokenType: "Bearer" };

describe("E-klase", () => {
  it("is unavailable by default and every data method throws", async () => {
    const p = new EklaseProvider(loadEklaseConfig({}));
    expect(p.availability()).toEqual({ availability: "unavailable", reason: { key: "integrations.eklase.unavailable" } });
    expect(() => p.authorizeUrl({ redirectUri: "https://x", state: "s" })).toThrow(IntegrationUnavailableError);
    for (const call of [() => p.getTimetable(tokens, { from: "", to: "" }), () => p.getHomework(tokens, { from: "", to: "" }), () => p.getGrades(tokens, { from: "", to: "" }), () => p.handleCallback({ code: "c", redirectUri: "r" })]) {
      await expect(call()).rejects.toBeInstanceOf(IntegrationUnavailableError);
    }
    expect((await p.getStatus(null)).message?.key).toBe("integrations.eklase.unavailable");
  });

  it("requires official credentials and endpoints when the flag is on", () => {
    const p = new EklaseProvider(loadEklaseConfig({ EKLASE_INTEGRATION_ENABLED: "true", EKLASE_CLIENT_ID: "id" }));
    expect(p.availability().availability).toBe("requires_configuration");
  });

  it("with flag + official config: OAuth works, data stays unavailable pending the official API", async () => {
    const env = {
      EKLASE_INTEGRATION_ENABLED: "true",
      EKLASE_CLIENT_ID: "id",
      EKLASE_CLIENT_SECRET: "sec",
      EKLASE_AUTHORIZE_URL: "https://official.example/authorize",
      EKLASE_TOKEN_URL: "https://official.example/token",
      EKLASE_API_BASE_URL: "https://official.example/api",
    };
    const m = mockFetch([["POST https://official.example/token", () => ({ json: { access_token: "t", expires_in: 60 } })]]);
    const p = new EklaseProvider(loadEklaseConfig(env), { fetch: m.fetch });
    expect(p.availability()).toEqual({ availability: "unavailable", reason: { key: "integrations.eklase.apiSpecPending" } });
    expect(p.authorizeUrl({ redirectUri: "https://x/cb", state: "s" })).toMatch(/^https:\/\/official\.example\/authorize\?/);
    await expect(p.handleCallback({ code: "c", redirectUri: "https://x/cb" })).resolves.toMatchObject({ accessToken: "t" });
    await expect(p.getHomework(tokens, { from: "", to: "" })).rejects.toBeInstanceOf(IntegrationUnavailableError);
  });

  it("planned providers report planned", async () => {
    const p = new PlannedSchoolProvider("moodle");
    expect(p.availability().availability).toBe("planned");
    await expect(p.getTimetable()).rejects.toMatchObject({ availability: "planned" });
  });
});

describe("detectScheduleChanges", () => {
  const lesson = (over: Partial<SchoolLesson>): SchoolLesson => ({ externalId: "l1", date: "2026-12-21", lessonNumber: 1, startTime: "08:30", endTime: "09:10", subject: "Fizika", teacher: "A", room: "101", cancelled: false, ...over });
  it("finds cancellations, moves, room/teacher changes and additions", () => {
    const prev = [lesson({}), lesson({ externalId: "l2", lessonNumber: 2, subject: "Ķīmija" }), lesson({ externalId: "l3", lessonNumber: 3, subject: "Vēsture" })];
    const cur = [lesson({ room: "202" }), lesson({ externalId: "l2", lessonNumber: 2, subject: "Ķīmija", cancelled: true }), lesson({ externalId: "l4", lessonNumber: 5, subject: "Sports" })];
    expect(detectScheduleChanges(prev, cur).map((c) => [c.kind, c.lesson.externalId])).toEqual([
      ["room_changed", "l1"],
      ["lesson_cancelled", "l2"],
      ["lesson_added", "l4"],
      ["lesson_cancelled", "l3"],
    ]);
  });
});

describe("integration catalogue", () => {
  it("is honest about availability", () => {
    const cat = getIntegrationCatalog({}, { platform: "web" });
    const by = Object.fromEntries(cat.map((e) => [e.id, e.availability]));
    expect(by).toEqual({
      manual: "available",
      screenshot_import: "available",
      text_import: "available",
      pdf_import: "available",
      ics_import: "available",
      google_calendar: "requires_configuration",
      outlook_calendar: "requires_configuration",
      device_calendar: "unavailable",
      eklase: "unavailable",
      mykoob: "planned",
      google_classroom: "planned",
      teams_education: "planned",
      moodle: "planned",
    });
    const mobile = getIntegrationCatalog({ GOOGLE_CALENDAR_CLIENT_ID: "a", GOOGLE_CALENDAR_CLIENT_SECRET: "b" }, { platform: "ios" });
    expect(mobile.find((e) => e.id === "device_calendar")!.availability).toBe("available");
    expect(mobile.find((e) => e.id === "google_calendar")!.availability).toBe("available");
    expect(cat.every((e) => e.availability === "available" || e.reason !== null)).toBe(true);
  });
});

describe("import validation", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
  it("sniffs magic numbers", () => {
    expect(sniffMimeType(png)).toBe("image/png");
    expect(sniffMimeType(new TextEncoder().encode("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffMimeType(new TextEncoder().encode("BEGIN:VCALENDAR\r\n"))).toBe("text/calendar");
  });
  it("validates files and text", () => {
    expect(validateImportFiles("screenshot", [{ name: "a.png", mimeType: "image/png", sizeBytes: 1000 }], [png])).toEqual({ ok: true });
    expect(validateImportFiles("screenshot", [{ name: "a.png", mimeType: "image/png", sizeBytes: 1000 }], [new TextEncoder().encode("%PDF-1.7")])).toMatchObject({ ok: false, error: { key: "import.errors.unsupportedType" } });
    expect(validateImportFiles("pdf", [{ name: "a.pdf", mimeType: "application/pdf", sizeBytes: 50 * 1024 * 1024 }])).toMatchObject({ ok: false, error: { key: "import.errors.fileTooLarge" } });
    expect(validateImportFiles("ics", [{ name: "c.ics", mimeType: "text/plain", sizeBytes: 10 }], [new TextEncoder().encode("hello")])).toMatchObject({ ok: false });
    expect(validateImportText("  ")).toMatchObject({ ok: false });
  });
});
