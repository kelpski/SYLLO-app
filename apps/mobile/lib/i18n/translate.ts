/**
 * Translation for the mobile app: mobile-only catalogue first, then the shared ICU catalogue
 * (`@syllo/i18n`, with English → key fallback). Pure — unit-testable.
 */
import { formatEngineMessage, t as sharedT, type Locale, type MessageKey as SharedKey, type MessageParams, type NameResolver } from "@syllo/i18n";

import { IntlMessageFormat } from "intl-messageformat";

import { withBrand } from "../brand";
import { en as mobileEn, lv as mobileLv, type MobileMessageKey } from "./mobileCatalog";

export type { Locale };
export type MessageKey = MobileMessageKey | SharedKey | (string & {});
export type TParams = MessageParams;

const mobile = { en: mobileEn, lv: mobileLv } as const;

const ICU = /\{\s*\w+\s*,\s*(plural|select|selectordinal)\s*,/;
const icuCache = new Map<string, IntlMessageFormat>();

/** `{name}` substitution; ICU plural/select messages go through intl-messageformat. */
export function format(template: string, vars?: TParams, locale: Locale = "en"): string {
  if (ICU.test(template)) {
    const k = `${locale}\u0000${template}`;
    let f = icuCache.get(k);
    if (!f) {
      f = new IntlMessageFormat(template, locale === "lv" ? "lv-LV" : "en-GB", undefined, { ignoreTag: true });
      icuCache.set(k, f);
    }
    try {
      const out = f.format(vars as Record<string, string | number | boolean | Date | null | undefined>);
      return Array.isArray(out) ? out.join("") : String(out);
    } catch {
      return template;
    }
  }
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
}

export function translate(locale: Locale, key: MessageKey, vars?: TParams): string {
  const local = (mobile[locale] as Record<string, string>)[key] ?? (mobile.en as Record<string, string>)[key];
  if (local !== undefined) return withBrand(format(local, vars, locale));
  return withBrand(sharedT(locale, key, vars));
}

/**
 * Planning-engine / AI / notification message descriptors (`{ key, params }`): id params
 * (`taskId`, `subjectId`, `eventId`) are resolved to names and ISO dates formatted.
 */
export function translateMessage(
  locale: Locale,
  m: { key: string; params?: Readonly<Record<string, string | number | boolean | null | undefined>> },
  resolveName?: NameResolver,
): string {
  const local = (mobile[locale] as Record<string, string>)[m.key];
  if (local !== undefined) return withBrand(format(local, m.params as TParams, locale));
  return withBrand(formatEngineMessage(locale, m, resolveName));
}

export type { NameResolver };
