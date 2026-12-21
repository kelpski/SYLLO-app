import "server-only";

import { cookies, headers } from "next/headers";
import { createTranslator, isLocale, LOCALE_COOKIE, negotiateLocale, type Locale } from "./core";

export async function getLocale(): Promise<Locale> {
  const cookieStore = await cookies();
  const fromCookie = cookieStore.get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  const headerStore = await headers();
  return negotiateLocale(headerStore.get("accept-language"));
}

export async function getT() {
  const locale = await getLocale();
  return { locale, t: createTranslator(locale) };
}
