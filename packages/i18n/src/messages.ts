import en from "./locales/en.json";
import lv from "./locales/lv.json";

export const locales = ["lv", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "lv";
export const fallbackLocale: Locale = "en";

/** Message catalogue shape (English is the source of truth for keys). */
export type Messages = typeof en;

export const messages: Record<Locale, Messages> = { en, lv };

/** BCP-47 tag used for Intl formatting. English uses en-GB for European date/number formats. */
export const intlLocale: Record<Locale, string> = { lv: "lv-LV", en: "en-GB" };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}

/** Best supported locale for an Accept-Language header / device locale list. */
export function resolveLocale(preferred: string | readonly string[] | null | undefined): Locale {
  const list = typeof preferred === "string" ? preferred.split(",") : (preferred ?? []);
  for (const raw of list) {
    const tag = raw.split(";")[0]?.trim().toLowerCase() ?? "";
    const base = tag.split("-")[0];
    if (isLocale(base)) return base;
  }
  return defaultLocale;
}

type Join<K extends string, P extends string> = `${K}.${P}`;
/** Union of every dot-separated leaf key, e.g. "dashboard.greeting.morning". */
export type MessageKey<T = Messages> = {
  [K in keyof T & string]: T[K] extends string ? K : T[K] extends Record<string, unknown> ? Join<K, MessageKey<T[K]>> : never;
}[keyof T & string];

/** Look up a raw (unformatted) message; undefined if missing. */
export function getMessage(locale: Locale, key: string): string | undefined {
  let node: unknown = messages[locale];
  for (const part of key.split(".")) {
    if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
      node = (node as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof node === "string" ? node : undefined;
}

/** All leaf keys of a catalogue (used by tests and tooling). */
export function flattenKeys(tree: unknown, prefix = ""): string[] {
  if (!tree || typeof tree !== "object") return [];
  return Object.entries(tree as Record<string, unknown>).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === "string" ? [key] : flattenKeys(v, key);
  });
}
