/** Option lists for profile / region forms. */
export const COUNTRY_CODES = ["LV", "LT", "EE", "FI", "SE", "NO", "DK", "PL", "DE", "GB", "IE", "NL", "BE", "FR", "ES", "IT", "UA", "US"] as const;

export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale === "lv" ? "lv-LV" : "en-GB"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

const FALLBACK_ZONES = ["Europe/Riga", "Europe/Vilnius", "Europe/Tallinn", "Europe/Helsinki", "Europe/Stockholm", "Europe/Berlin", "Europe/London", "UTC"];

export function timeZones(): string[] {
  try {
    const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone");
    if (list?.length) return list.includes("Europe/Riga") ? list : ["Europe/Riga", ...list];
  } catch {
    // older engines
  }
  return FALLBACK_ZONES;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const DATE_FORMATS = ["dd.MM.yyyy", "yyyy-MM-dd", "dd/MM/yyyy", "MM/dd/yyyy"] as const;

/** Default Latvian school year containing `today` (1 Sept – 31 May). */
export function defaultSchoolYear(today: string): { name: string; starts_on: string; ends_on: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const start = month >= 7 ? year : year - 1;
  return { name: `${start}./${start + 1}.`, starts_on: `${start}-09-01`, ends_on: `${start + 1}-05-31` };
}
