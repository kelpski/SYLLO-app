import { IntlMessageFormat } from "intl-messageformat";
import { fallbackLocale, getMessage, intlLocale, type Locale, type MessageKey } from "./messages";

export type MessageParams = Record<string, string | number | boolean | Date | null | undefined>;

const cache = new Map<string, IntlMessageFormat>();

function compile(locale: Locale, key: string, message: string): IntlMessageFormat {
  const cacheKey = `${locale}\u0000${key}`;
  let formatter = cache.get(cacheKey);
  if (!formatter) {
    formatter = new IntlMessageFormat(message, intlLocale[locale], undefined, { ignoreTag: true });
    cache.set(cacheKey, formatter);
  }
  return formatter;
}

export interface TranslateOptions {
  /** Called when a key is missing in the requested locale (e.g. to log in development). */
  onMissing?: (locale: Locale, key: string) => void;
}

/**
 * Format a catalogue message with ICU params.
 * Falls back to English, then to the key itself — it never throws for missing keys.
 *
 *   t("lv", "common.count.tasks", { count: 21 }) // "21 uzdevums"
 */
export function t(locale: Locale, key: MessageKey | (string & {}), params?: MessageParams, options?: TranslateOptions): string {
  let resolvedLocale = locale;
  let message = getMessage(locale, key);
  if (message === undefined) {
    options?.onMissing?.(locale, key);
    message = getMessage(fallbackLocale, key);
    resolvedLocale = fallbackLocale;
  }
  if (message === undefined) return key;
  const result = compile(resolvedLocale, key, message).format(params as Record<string, string | number | boolean | Date | null | undefined>);
  return Array.isArray(result) ? result.join("") : String(result);
}

/** Bind a locale once: `const tr = createTranslator("lv"); tr("nav.home")`. */
export function createTranslator(locale: Locale, options?: TranslateOptions) {
  return (key: MessageKey | (string & {}), params?: MessageParams) => t(locale, key, params, options);
}

export type Translator = ReturnType<typeof createTranslator>;

/** Structured message (e.g. emitted by the planning engine) → string. */
export interface MessageDescriptor {
  key: string;
  params?: MessageParams;
}

export function formatMessage(locale: Locale, descriptor: MessageDescriptor, options?: TranslateOptions): string {
  return t(locale, descriptor.key, descriptor.params, options);
}

/** Clear the compiled-message cache (tests / hot reload). */
export function clearMessageCache() {
  cache.clear();
}
