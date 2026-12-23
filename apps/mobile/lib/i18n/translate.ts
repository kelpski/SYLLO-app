/**
 * Translation for the mobile app: mobile-only catalogue first, then the shared ICU catalogue
 * (`@syllo/i18n`, with English → key fallback). Pure — unit-testable.
 */
import { formatEngineMessage, t as sharedT, type Locale, type MessageKey as SharedKey, type MessageParams, type NameResolver } from "@syllo/i18n";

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
  if (local !== undefined) return format(local, m.params as TParams);
  return formatEngineMessage(locale, m, resolveName);
}

export type { NameResolver };
