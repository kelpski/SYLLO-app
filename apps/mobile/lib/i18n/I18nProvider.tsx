/**
 * Locale: persisted choice → device language → Latvian default (`@syllo/i18n` defaultLocale).
 * `t()` resolves mobile-only keys, then the shared ICU catalogue.
 */
import { intlLocale, resolveLocale } from "@syllo/i18n";
import { getLocales } from "expo-localization";
import Storage from "expo-sqlite/kv-store";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { translate, translateMessage, type Locale, type MessageKey, type NameResolver, type TParams } from "./translate";

const KEY = "syllo.locale";

function deviceLocale(): Locale {
  return resolveLocale(getLocales().map((l) => l.languageTag));
}

function storedLocale(): Locale | null {
  try {
    const v = Storage.getItemSync(KEY);
    return v === "en" || v === "lv" ? v : null;
  } catch {
    return null;
  }
}

export type TFunction = (key: MessageKey, vars?: TParams) => string;

interface I18nContextValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: TFunction;
  tm: (m: { key: string; params?: Readonly<Record<string, string | number | boolean | null | undefined>> }, resolveName?: NameResolver) => string;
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
      tm: (m, resolveName) => translateMessage(locale, m, resolveName),
      intlLocale: intlLocale[locale],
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
