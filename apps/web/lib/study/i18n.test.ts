import { flattenKeys } from "@syllo/i18n";
import { IntlMessageFormat } from "intl-messageformat";
import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n/core";
import { STUDY_MESSAGES, createStudyTranslator, studyMessage } from "./i18n";

describe("study catalogue", () => {
  it("has identical keys in en and lv", () => {
    expect(flattenKeys(STUDY_MESSAGES.lv).sort()).toEqual(flattenKeys(STUDY_MESSAGES.en).sort());
  });

  it("every message is valid ICU in both languages", () => {
    for (const locale of ["en", "lv"] as const) {
      for (const key of flattenKeys(STUDY_MESSAGES[locale])) {
        const msg = studyMessage(locale, key.replace(/^studyEnv\./, ""))!;
        expect(() => new IntlMessageFormat(msg, locale, undefined, { ignoreTag: true }), `${locale}:${key}`).not.toThrow();
      }
    }
  });

  it("formats plurals and falls back to the app catalogue", () => {
    const lv = createStudyTranslator("lv", createTranslator("lv"));
    expect(lv("prep.daysLeft", { count: 1 })).toBe("pēc 1 dienas");
    expect(lv("prep.daysLeft", { count: 5 })).toBe("pēc 5 dienām");
    expect(lv("common.actions.save")).toBe(createTranslator("lv")("common.actions.save"));
    const en = createStudyTranslator("en", createTranslator("en"));
    expect(en("upload.submit", { count: 2 })).toBe("Upload 2 files");
  });
});
