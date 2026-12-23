/**
 * Translation for the mobile app: mobile-only catalogue first, then the shared ICU catalogue
 * (`@syllo/i18n`, with English → key fallback). Pure — unit-testable.
 */
import { t as sharedT, type Locale, type MessageKey as SharedKey, type MessageParams } from "@syllo/i18n";

import { en as mobileEn, lv as mobileLv, type MobileMessageKey } from "./mobileCatalog";

export type { Locale };
export type MessageKey = MobileMessageKey | SharedKey | (string & {});
export type TParams = MessageParams;

const mobile = { en: mobileEn, lv: mobileLv } as const;

export function format(template: string, vars?: TParams): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
}

export function translate(locale: Locale, key: MessageKey, vars?: TParams): string {
  const local = (mobile[locale] as Record<string, string>)[key] ?? (mobile.en as Record<string, string>)[key];
  if (local !== undefined) return format(local, vars);
  return sharedT(locale, key, vars);
}

/** Planning-engine / notification message descriptors (`{ key, params }`). */
export function translateMessage(locale: Locale, m: { key: string; params?: TParams }): string {
  return translate(locale, m.key, m.params);
}
