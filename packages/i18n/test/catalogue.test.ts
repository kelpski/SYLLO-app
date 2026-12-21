import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import { flattenKeys, getMessage, locales, messages, t } from "../src";

const enKeys = flattenKeys(messages.en).sort();

/** Collect argument names used in an ICU AST (to check params match across locales). */
function argNames(ast: MessageFormatElement[], out = new Set<string>()): Set<string> {
  for (const el of ast) {
    if (el.type === TYPE.argument || el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) out.add(el.value);
    if (el.type === TYPE.plural || el.type === TYPE.select) {
      out.add(el.value);
      for (const opt of Object.values(el.options)) argNames(opt.value, out);
    }
    if (el.type === TYPE.tag) argNames(el.children, out);
  }
  return out;
}

describe("catalogues", () => {
  it("lv and en have identical key sets", () => {
    expect(flattenKeys(messages.lv).sort()).toEqual(enKeys);
  });

  it("has a substantial catalogue", () => {
    expect(enKeys.length).toBeGreaterThan(1000);
  });

  it.each(locales)("%s: no empty strings, every message parses", (locale) => {
    for (const key of enKeys) {
      const message = getMessage(locale, key);
      expect(message, key).toBeTypeOf("string");
      expect(message!.trim().length, `${locale}:${key} is empty`).toBeGreaterThan(0);
      expect(() => parse(message!, { ignoreTag: true }), `${locale}:${key}`).not.toThrow();
    }
  });

  it("lv and en messages use the same ICU arguments", () => {
    for (const key of enKeys) {
      const en = [...argNames(parse(getMessage("en", key)!, { ignoreTag: true }))].sort();
      const lv = [...argNames(parse(getMessage("lv", key)!, { ignoreTag: true }))].sort();
      expect(lv, key).toEqual(en);
    }
  });

  it("lv plural messages provide zero/one/other where plural forms are used", () => {
    const check = (ast: MessageFormatElement[], key: string) => {
      for (const el of ast) {
        if (el.type === TYPE.plural) {
          const opts = Object.keys(el.options);
          expect(opts, key).toContain("one");
          expect(opts, key).toContain("other");
          expect(opts, key).toContain("zero");
          for (const o of Object.values(el.options)) check(o.value, key);
        }
        if (el.type === TYPE.select) for (const o of Object.values(el.options)) check(o.value, key);
      }
    };
    for (const key of enKeys) check(parse(getMessage("lv", key)!, { ignoreTag: true }), key);
  });

  it("uses the Latvian glossary", () => {
    expect(t("lv", "nav.home")).toBe("Sākums");
    expect(t("lv", "nav.calendar")).toBe("Kalendārs");
    expect(t("lv", "nav.tasks")).toBe("Uzdevumi");
    expect(t("lv", "nav.homework")).toBe("Mājasdarbi");
    expect(t("lv", "nav.assistant")).toBe("MI asistents");
    expect(t("lv", "nav.insights")).toBe("Statistika");
    expect(t("lv", "nav.upcomingTests")).toBe("Gaidāmie pārbaudes darbi");
    expect(t("lv", "tasks.statuses.completed")).toBe("Izpildīts");
    expect(t("lv", "tasks.statuses.overdue")).toBe("Nokavēts");
    expect(t("lv", "nav.materials")).toBe("Mācību materiāli");
    expect(t("lv", "nav.settings")).toBe("Iestatījumi");
  });

  it("contains the exact E-klase unavailable message", () => {
    expect(t("en", "import.eklaseUnavailable")).toBe(
      "Automatic E-klase synchronisation is currently unavailable. You can import your school information using screenshots or copied text.",
    );
    expect(t("en", "settings.integrations.eklase.unavailable")).toBe(t("en", "import.eklaseUnavailable"));
    expect(t("en", "onboarding.steps.timetable.eklaseUnavailable")).toBe(t("en", "import.eklaseUnavailable"));
  });

  it("covers every task type, notification category and priority level", () => {
    const taskTypes = ["homework", "test", "formative_assessment", "summative_assessment", "exam", "presentation", "research_project", "reading", "revision", "assignment", "group_project", "practical_work", "personal", "custom"];
    const categories = ["morning_briefing", "upcoming_lesson", "homework_deadline", "assessment_reminder", "study_session_reminder", "schedule_conflict", "missed_study_session", "new_imported_assignment", "updated_assignment", "preparation_recommendation", "evening_summary", "weekly_report"];
    for (const locale of locales) {
      for (const type of taskTypes) expect(getMessage(locale, `tasks.types.${type}`), type).toBeTruthy();
      for (const c of categories) {
        expect(getMessage(locale, `notifications.categories.${c}`), c).toBeTruthy();
        expect(getMessage(locale, `notifications.templates.${c}.title`), c).toBeTruthy();
        expect(getMessage(locale, `notifications.templates.${c}.body`), c).toBeTruthy();
      }
      for (const level of ["critical", "high", "medium", "low"]) expect(getMessage(locale, `priority.levels.${level}`)).toBeTruthy();
    }
  });
});
