/**
 * Formatting for structured messages emitted by @syllo/planning-engine, @syllo/ai,
 * @syllo/integrations and @syllo/notifications (`{ key, params }`).
 *
 * Engines pass ids (`subjectId`, `taskId`, `eventId`) and ISO dates; this resolves ids to
 * display names and dates to localised short dates before ICU formatting. Minutes, counts and
 * enum params (`level`, `eventType`, `period`, `type`, `order`) are left as-is — the catalogue
 * messages handle them with units and ICU `select`.
 */
import { formatDate, type DateStyle } from "./format";
import type { Locale } from "./messages";
import { t, type MessageParams, type TranslateOptions } from "./translate";

export type EngineIdKind = "subject" | "task" | "event";

export interface EngineMessage {
  key: string;
  params?: Readonly<Record<string, string | number | boolean | null | undefined>>;
}

/** Return the display name for an id, or null/undefined when unknown. */
export type NameResolver = (kind: EngineIdKind, id: string) => string | null | undefined;

export const ENGINE_ID_PARAMS: Readonly<Record<string, EngineIdKind>> = {
  subjectId: "subject",
  taskId: "task",
  eventId: "event",
};

export const ENGINE_DATE_PARAMS: ReadonlySet<string> = new Set(["date", "fromDate", "toDate", "dueDate"]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface EngineFormatOptions extends TranslateOptions {
  /** Shown when an id can't be resolved; defaults to t("common.unknownItem"). */
  fallbackName?: string;
  /** Style for ISO date params (default "short": "22. dec." / "22 Dec"). */
  dateStyle?: DateStyle;
}

/** Resolve id and date params to display values (useful when a caller formats the message itself). */
export function resolveEngineParams(
  locale: Locale,
  params: EngineMessage["params"],
  resolveName?: NameResolver,
  options: EngineFormatOptions = {},
): MessageParams {
  const out: MessageParams = { ...params };
  for (const [param, kind] of Object.entries(ENGINE_ID_PARAMS)) {
    if (!(param in out)) continue;
    const id = out[param];
    const name = id === null || id === undefined || id === "" ? undefined : resolveName?.(kind, String(id));
    out[param] = name ? name : (options.fallbackName ?? t(locale, "common.unknownItem"));
  }
  for (const param of ENGINE_DATE_PARAMS) {
    const value = out[param];
    if (typeof value === "string" && ISO_DATE.test(value)) {
      // Date-only values: format at UTC noon in UTC so no timezone can shift the day.
      out[param] = formatDate(new Date(`${value}T12:00:00Z`), locale, { timeZone: "UTC", style: options.dateStyle ?? "short" });
    }
  }
  return out;
}

/**
 * Format an engine message for display.
 *
 *   formatEngineMessage("lv", { key: "insights.subjectNeedsMorePrep", params: { subjectId: "s1" } },
 *     (kind, id) => subjectsById[id]?.name)
 *   // → "Priekšmetam “Matemātika” noderētu vairāk gatavošanās laika"
 */
export function formatEngineMessage(
  locale: Locale,
  message: EngineMessage,
  resolveName?: NameResolver,
  options: EngineFormatOptions = {},
): string {
  return t(locale, message.key, resolveEngineParams(locale, message.params, resolveName, options), options);
}
