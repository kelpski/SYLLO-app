import { describe, expect, it, vi } from "vitest";
import { createTranslator, formatMessage, resolveLocale, t } from "../src";

describe("t()", () => {
  it.each([
    [0, "0 uzdevumu"],
    [1, "1 uzdevums"],
    [2, "2 uzdevumi"],
    [10, "10 uzdevumu"],
    [11, "11 uzdevumu"],
    [21, "21 uzdevums"],
    [22, "22 uzdevumi"],
  ])("lv plural %i → %s", (count, expected) => {
    expect(t("lv", "common.count.tasks", { count })).toBe(expected);
  });

  it.each([
    [0, "0 tasks"],
    [1, "1 task"],
    [2, "2 tasks"],
    [11, "11 tasks"],
    [21, "21 tasks"],
  ])("en plural %i → %s", (count, expected) => {
    expect(t("en", "common.count.tasks", { count })).toBe(expected);
  });

  it("handles exact =0 matches alongside the lv zero category", () => {
    expect(t("lv", "dashboard.overview.lessons", { count: 0 })).toBe("Šodien nav stundu");
    expect(t("lv", "dashboard.overview.lessons", { count: 10 })).toBe("Šodien 10 stundu");
    expect(t("lv", "dashboard.overview.lessons", { count: 1 })).toBe("Šodien 1 stunda");
    expect(t("lv", "dashboard.overview.lessons", { count: 6 })).toBe("Šodien 6 stundas");
  });

  it("renders the morning briefing notification", () => {
    expect(t("en", "notifications.morning_briefing.body", { lessonCount: 6, dueTodayCount: 1 })).toBe("6 lessons today, 1 task due.");
    expect(t("en", "notifications.morning_briefing.body", { lessonCount: 1, dueTodayCount: 0 })).toBe("1 lesson today, nothing due.");
    expect(t("lv", "notifications.morning_briefing.body", { lessonCount: 21, dueTodayCount: 2 })).toBe("Šodien 21 stunda, jāiesniedz 2 uzdevumi.");
    expect(t("lv", "notifications.morning_briefing.bodyWithTest", { testCount: 1, firstTestTitle: "Fizika PD", lessonCount: 6, dueTodayCount: 0 })).toBe(
      "Šodien pārbaudes darbs: Fizika PD. 6 stundas, vairāk nekas nav jāiesniedz.",
    );
  });

  it("formats greetings and completion copy", () => {
    expect(t("en", "dashboard.greeting.morning", { name: "Elza" })).toBe("Good morning, Elza.");
    expect(t("lv", "dashboard.greeting.evening", { name: "Elza" })).toBe("Labvakar, Elza!");
    expect(t("en", "dashboard.completion.title")).toBe("You're all caught up.");
    expect(t("en", "dashboard.completion.eveningSubtitle")).toBe("Enjoy the rest of your evening.");
  });

  it("formats engine reason descriptors", () => {
    expect(formatMessage("lv", { key: "priority.reason.dueInDays", params: { days: 3 } })).toBe("Termiņš pēc 3 dienām");
    expect(formatMessage("lv", { key: "priority.reason.dueInDays", params: { days: 21 } })).toBe("Termiņš pēc 21 dienas");
    expect(formatMessage("en", { key: "priority.reason.overdue", params: { days: 1 } })).toBe("Overdue by 1 day");
    expect(formatMessage("en", { key: "priority.reason.blockedBy", params: { count: 2 } })).toBe("Waiting on 2 unfinished tasks");
    expect(formatMessage("lv", { key: "priority.reason.blockedBy", params: { count: 1 } })).toBe("Gaida 1 nepabeigtu uzdevumu");
    expect(formatMessage("lv", { key: "priority.reason.manualOverride", params: { level: "high", computedLevel: "low" } })).toBe(
      "Tu iestatīji prioritāti “augsta”. Werloo ieteiktu “zema”.",
    );
  });

  it("passes prices as params", () => {
    expect(t("en", "subscription.plans.pro.monthly", { price: "€4.99" })).toBe("€4.99 / month");
    expect(t("lv", "subscription.plans.pro.yearly", { price: "39,99 €" })).toBe("39,99 € gadā");
  });

  it("falls back to English, then to the key", () => {
    const onMissing = vi.fn();
    expect(t("lv", "does.not.exist", undefined, { onMissing })).toBe("does.not.exist");
    expect(onMissing).toHaveBeenCalledWith("lv", "does.not.exist");
  });

  it("createTranslator binds a locale", () => {
    const tr = createTranslator("lv");
    expect(tr("common.actions.undo")).toBe("Atsaukt");
  });

  it("resolves locales", () => {
    expect(resolveLocale("en-US,en;q=0.9")).toBe("en");
    expect(resolveLocale(["lv-LV"])).toBe("lv");
    expect(resolveLocale("de-DE")).toBe("lv");
    expect(resolveLocale(undefined)).toBe("lv");
  });
});
