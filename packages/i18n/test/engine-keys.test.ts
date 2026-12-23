import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { flattenKeys, formatEngineMessage, getMessage, locales, messages, resolveEngineParams } from "../src";

/**
 * Walks the packages that emit `{ key, params }` messages and asserts every key exists in both
 * catalogues. Dynamic keys must be listed in TEMPLATE_EXPANSIONS — a new template fails the
 * test until it is handled here and translated.
 */
const PACKAGES = fileURLToPath(new URL("../../", import.meta.url));
const SOURCE_PACKAGES = ["planning-engine", "ai", "integrations", "notifications"];
const NS = "priority|availability|scheduler|reschedule|conflict|workload|freeTime|quick|duplicate|insights|recovery|backpack|daily|ai|import|integrations|notifications";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" || name === "test" ? [] : walk(path);
    return /\.ts$/.test(name) && !/\.(test|spec)\.ts$/.test(name) ? [path] : [];
  });
}

const read = (rel: string) => readFileSync(join(PACKAGES, rel), "utf8");
const sources = Object.fromEntries(
  SOURCE_PACKAGES.map((pkg) => [pkg, walk(join(PACKAGES, pkg, "src")).map((f) => readFileSync(f, "utf8")).join("\n")]),
);
const allSources = Object.values(sources).join("\n");

/* ------------------------------- README keys ------------------------------ */

interface ReadmeKey {
  key: string;
  params: string[];
}

function readmeKeys(): ReadmeKey[] {
  const readme = read("planning-engine/README.md");
  const section = readme.slice(readme.indexOf("## i18n message keys"));
  const out: ReadmeKey[] = [];
  let prefix = "";
  for (const line of section.split("\n")) {
    if (!line.trim().startsWith("- ")) continue;
    for (const [, token] of line.matchAll(/`([^`]+)`/g)) {
      let name = token!.trim();
      let params: string[] = [];
      const trailing = /\{([^{}|]*)\}$/.exec(name);
      if (trailing) {
        params = trailing[1]!.split(",").map((p) => p.trim()).filter(Boolean);
        name = name.slice(0, trailing.index);
      }
      const isFull = new RegExp(`^(${NS})\\.`).test(name);
      const alt = /\{([^}]*\|[^}]*)\}/.exec(name);
      if (isFull) prefix = (alt ? name.slice(0, alt.index) : name).replace(/\.[^.]*$/, "").replace(/\.$/, "");
      const full = isFull ? name : `${prefix}.${name}`;
      const names = alt ? alt[1]!.split("|").map((v) => full.replace(alt[0], v)) : [full];
      for (const key of names) out.push({ key, params });
    }
  }
  return out;
}

/* ---------------------------- Source-code keys ---------------------------- */

const BACKPACK_ITEMS = readmeKeys()
  .map((k) => k.key)
  .filter((k) => k.startsWith("backpack.item.") && !k.endsWith(".custom") && !k.endsWith(".subjectMaterials"))
  .map((k) => k.slice("backpack.item.".length));

const listFromUnion = (source: string, typeName: string) => {
  const m = new RegExp(`type ${typeName}\\s*=([^;]+);`).exec(source);
  if (!m) throw new Error(`type ${typeName} not found`);
  return [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!);
};

const catalogIds = [...read("integrations/src/registry.ts").matchAll(/entry\("([a-z_]+)"/g)].map((m) => m[1]!);
const errorCodes = listFromUnion(read("integrations/src/errors.ts"), "IntegrationErrorCode");
const usageKinds = listFromUnion(read("ai/src/usage.ts"), "UsageKind");
const plannedIds = [...(/constructor\(readonly id:([^)]+)\)/.exec(read("integrations/src/eklase.ts"))?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!);
const LEVELS = ["critical", "high", "medium", "low"];
const FACTORS = readmeKeys()
  .map((k) => k.key)
  .filter((k) => k.startsWith("priority.factor."))
  .map((k) => k.slice("priority.factor.".length));

/** Literal keys that are bases completed with a suffix at runtime. */
const BASE_EXPANSIONS: Record<string, string[]> = {
  "priority.reason.due": ["Today", "Tomorrow", "InDays"],
  "priority.reason.assessment": ["Today", "Tomorrow", "InDays"],
  "notifications.homework_deadline.body": [".today", ".tomorrow", ".inDays"],
  "notifications.assessment_reminder.body": [".today", ".tomorrow", ".inDays"],
};

/** Template literal → concrete keys. */
const TEMPLATE_EXPANSIONS: Array<[RegExp, () => string[]]> = [
  [/^backpack\.item\.\$\{(item|r\.item)\}$/, () => BACKPACK_ITEMS.map((i) => `backpack.item.${i}`)],
  [/^priority\.factor\.\$\{[^}]+\}$/, () => FACTORS.map((f) => `priority.factor.${f}`)],
  [/^priority\.headline\.\$\{[^}]+\}$/, () => LEVELS.map((l) => `priority.headline.${l}`)],
  [/^ai\.usage\.limitReached\.(free|pro)\.\$\{kind\}$/, () => ["free", "pro"].flatMap((p) => usageKinds.map((k) => `ai.usage.limitReached.${p}.${k}`))],
  [/^integrations\.catalog\.\$\{id\}\.(name|description)$/, () => catalogIds.flatMap((id) => [`integrations.catalog.${id}.name`, `integrations.catalog.${id}.description`])],
  [/^integrations\.errors\.\$\{this\.code\}$/, () => errorCodes.map((c) => `integrations.errors.${c}`)],
  [/^integrations\.\$\{this\.id\}\.planned$/, () => plannedIds.map((id) => `integrations.${id}.planned`)],
  [
    /^ai\.tools\.\$\{reason ===/,
    () => {
      const line = /`ai\.tools\.\$\{([^`]+)\}`/.exec(sources.ai!)![1]!;
      return [...line.matchAll(/\?\s*"([A-Za-z]+)"|:\s*"([A-Za-z]+)"\s*$/g)].map((m) => `ai.tools.${m[1] ?? m[2]}`);
    },
  ],
];

function sourceKeys(): { keys: Set<string>; unhandled: string[] } {
  const keys = new Set<string>();
  const unhandled: string[] = [];
  for (const m of allSources.matchAll(new RegExp(`(["'\`])((?:${NS})\\.[A-Za-z0-9_.]+)\\1`, "g"))) {
    const key = m[2]!;
    const suffixes = BASE_EXPANSIONS[key];
    if (suffixes) for (const s of suffixes) keys.add(key + s);
    else keys.add(key);
  }
  for (const m of allSources.matchAll(new RegExp(`\`((?:${NS})\\.[^\`]*\\$\\{[^\`]*)\``, "g"))) {
    const template = m[1]!;
    const handler = TEMPLATE_EXPANSIONS.find(([re]) => re.test(template));
    if (!handler) unhandled.push(template);
    else for (const k of handler[1]()) keys.add(k);
  }
  return { keys, unhandled };
}

function argNames(ast: MessageFormatElement[], out = new Set<string>()): Set<string> {
  for (const el of ast) {
    if (el.type === TYPE.argument || el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) out.add(el.value);
    if (el.type === TYPE.plural || el.type === TYPE.select) {
      out.add(el.value);
      for (const opt of Object.values(el.options)) argNames(opt.value, out);
    }
  }
  return out;
}

/* ---------------------------------- Tests --------------------------------- */

describe("engine-emitted message keys", () => {
  const readme = readmeKeys();
  const { keys, unhandled } = sourceKeys();

  it("parses the planning-engine README and sources", () => {
    expect(readme.length).toBeGreaterThan(100);
    expect(readme.find((k) => k.key === "priority.reason.doesNotFit")?.params).toEqual(["neededMinutes", "availableMinutes"]);
    expect(readme.some((k) => k.key === "scheduler.session.revision")).toBe(true);
    expect(keys.size).toBeGreaterThan(200);
    expect(keys.has("ai.tools.tokenMismatch")).toBe(true);
    expect(keys.has("integrations.catalog.eklase.name")).toBe(true);
    expect(keys.has("notifications.homework_deadline.body.inDays")).toBe(true);
  });

  it("has no unhandled dynamic key templates", () => {
    expect(unhandled).toEqual([]);
  });

  it.each(locales)("%s: every key from sources and README exists", (locale) => {
    const all = new Set([...keys, ...readme.map((k) => k.key)]);
    const missing = [...all].filter((k) => getMessage(locale, k) === undefined).sort();
    expect(missing).toEqual([]);
  });

  it.each(locales)("%s: README messages only use documented params", (locale) => {
    for (const { key, params } of readme) {
      const used = [...argNames(parse(getMessage(locale, key)!, { ignoreTag: true }))];
      for (const arg of used) expect(params, `${locale}:${key} uses {${arg}}`).toContain(arg);
    }
  });

  it("priority.reason.* matches the engine exactly (no stale keys)", () => {
    const engine = readme.map((k) => k.key).filter((k) => k.startsWith("priority.reason.")).sort();
    const catalogue = flattenKeys(messages.en)
      .filter((k) => k.startsWith("priority.reason."))
      .sort();
    expect(catalogue).toEqual(engine);
  });
});

describe("formatEngineMessage", () => {
  const names: Record<string, string> = { s1: "Matemātika", t1: "Esejas melnraksts", e1: "Basketbols" };
  const resolve = (_kind: string, id: string) => names[id];

  it("resolves id params to names", () => {
    expect(formatEngineMessage("lv", { key: "insights.subjectNeedsMorePrep", params: { subjectId: "s1" } }, resolve)).toBe(
      "Priekšmetam “Matemātika” noderētu vairāk gatavošanās laika",
    );
    expect(
      formatEngineMessage(
        "en",
        { key: "daily.recommendation.beforeEvent", params: { minutes: 45, taskId: "t1", eventType: "sports_training", eventId: "e1" } },
        resolve,
      ),
    ).toBe("You have 45 min before “Basketbols” — a good time for “Esejas melnraksts”");
  });

  it("falls back when a name is unknown", () => {
    expect(formatEngineMessage("en", { key: "daily.next.continueSession", params: { taskId: "nope" } }, resolve)).toBe("Continue “Untitled”");
    expect(formatEngineMessage("lv", { key: "daily.next.continueSession", params: { taskId: "nope" } })).toBe("Turpini “Bez nosaukuma”");
  });

  it("formats ISO date params", () => {
    const out = formatEngineMessage("lv", {
      key: "workload.suggestion.moveSession",
      params: { fromDate: "2026-12-22", toDate: "2026-12-23", minutes: 30, taskId: "t1" },
    }, resolve);
    expect(out).toBe("Pārcel 30 min uzdevumam “Esejas melnraksts” no 22. dec. uz 23. dec.");
    expect(resolveEngineParams("en", { date: "2026-12-21" }).date).toBe("21 Dec");
  });

  it("formats enum selects and plurals", () => {
    expect(formatEngineMessage("lv", { key: "conflict.sessionOverlapsEvent", params: { minutes: 20, eventType: "sports_training" } })).toBe(
      "Mācību sesija pārklājas ar notikumu (treniņš) par 20 min",
    );
    expect(formatEngineMessage("lv", { key: "scheduler.reason.splitIntoSessions", params: { count: 3, minutes: 40 } })).toBe(
      "Sadalīts 3 sesijās līdz 40 min katra",
    );
    expect(formatEngineMessage("lv", { key: "priority.reason.overdue", params: { days: 21 } })).toBe("Nokavēts par 21 dienu");
    expect(formatEngineMessage("en", { key: "insights.averageTime", params: { type: "homework", minutes: 35 } })).toBe(
      "Homework: about 35 min on average",
    );
  });
});
