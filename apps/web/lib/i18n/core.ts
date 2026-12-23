/**
 * Translation layer: the shared @syllo/i18n catalogues (ICU MessageFormat) plus web-only
 * keys in `messages/extra.{en,lv}.json`, which take precedence. Missing keys fall back to
 * English, then to the key itself.
 */
import { getMessage, intlLocale, isLocale as isPackageLocale, locales, resolveLocale } from "@syllo/i18n";
import { IntlMessageFormat } from "intl-messageformat";
import extraEn from "../../messages/extra.en.json";
import extraLv from "../../messages/extra.lv.json";

export const LOCALES = locales;
export type Locale = (typeof locales)[number];
export const DEFAULT_LOCALE: Locale = "lv";
export const LOCALE_COOKIE = "syllo-locale";

export const EXTRA_MESSAGES: Record<Locale, unknown> = { en: extraEn, lv: extraLv };

export type TranslateVars = Record<string, string | number | boolean | Date | null | undefined>;
export type Translate = (key: string, vars?: TranslateVars) => string;

export const isLocale = (value: unknown): value is Locale => isPackageLocale(value);

function lookup(tree: unknown, key: string): string | undefined {
  let node: unknown = tree;
  for (const part of key.split(".")) {
    if (node && typeof node === "object" && part in (node as Record<string, unknown>)) node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === "string" ? node : undefined;
}

/** Optional additional catalogues (e.g. messages/study.{en,lv}.json), checked first. */
export type MessageOverlay = Partial<Record<Locale, unknown>>;

/** Raw message for a key in one locale (overlay, then web extra catalogue, then shared). */
export function rawMessage(locale: Locale, key: string, overlay?: MessageOverlay): string | undefined {
  return (overlay ? lookup(overlay[locale], key) : undefined) ?? lookup(EXTRA_MESSAGES[locale], key) ?? getMessage(locale, key);
}

const cache = new Map<string, IntlMessageFormat | null>();

function format(locale: Locale, key: string, message: string, vars?: TranslateVars): string {
  const cacheKey = `${locale}\u0000${key}`;
  let compiled = cache.get(cacheKey);
  if (compiled === undefined) {
    try {
      compiled = new IntlMessageFormat(message, intlLocale[locale], undefined, { ignoreTag: true });
    } catch {
      compiled = null; // malformed ICU: show the raw message rather than crash
    }
    cache.set(cacheKey, compiled);
  }
  if (!compiled) return message;
  try {
    const out = compiled.format(vars as Record<string, string | number | boolean | Date | null | undefined>);
    return Array.isArray(out) ? out.join("") : String(out);
  } catch {
    return message;
  }
}

/** Simple `{name}` interpolation (kept for callers that build strings manually). */
export function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export function createTranslator(locale: Locale, overlay?: MessageOverlay): Translate {
  return (key, vars) => {
    const own = rawMessage(locale, key, overlay);
    if (own !== undefined) return format(locale, key, own, vars);
    const fallback = rawMessage("en", key, overlay);
    if (fallback !== undefined) return format("en", key, fallback, vars);
    return key;
  };
}

export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  return resolveLocale(acceptLanguage);
}

export { intlLocale };
