/**
 * Locale selection: profile locale → persisted override → device language → English.
 * TODO(stage2): back this with i18next + `@syllo/i18n` catalogues and date/plural formatters.
 */
import { getLocales } from "expo-localization";
import Storage from "expo-sqlite/kv-store";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { translate, type Locale, type MessageKey } from "./catalog";

const KEY = "syllo.locale";

function deviceLocale(): Locale {
  const lang = getLocales()[0]?.languageCode ?? "en";
  return lang === "lv" ? "lv" : "en";
}

function storedLocale(): Locale | null {
  try {
    const v = Storage.getItemSync(KEY);
    return v === "en" || v === "lv" ? v : null;
  } catch {
    return null;
  }
}

export type TFunction = (key: MessageKey, vars?: Record<string, string | number>) => string;

interface I18nContextValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: TFunction;
  /** BCP-47 tag for Intl formatting. */
  intlLocale: string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => storedLocale() ?? deviceLocale());
  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    void Storage.setItemAsync(KEY, l);
  }, []);
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => translate(locale, key, vars),
      intlLocale: locale === "lv" ? "lv-LV" : "en-GB",
    }),
    [locale, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>.");
  return ctx;
}

export function useT(): TFunction {
  return useI18n().t;
}
