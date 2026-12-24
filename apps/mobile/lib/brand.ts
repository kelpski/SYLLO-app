/**
 * The one place the visible app name lives for UI strings. A rebrand is pending (name not
 * final): change `BRAND.name` here and every catalogue string ("Syllo …", shared and mobile) is
 * rewritten at lookup time by `lib/i18n/translate.ts`. NOT covered here (change separately):
 * `app.config.ts` (store/launcher name, bundle ids, scheme `syllo://`), widget kind ids
 * (`SylloToday`…) and the literal fallback text widgets show before their first snapshot.
 */
export const BRAND = {
  /** Name as catalogues write it today. */
  catalogueName: "Syllo",
  /** Visible name. */
  name: "Syllo",
} as const;

const WORD = new RegExp(`\\b${BRAND.catalogueName}\\b`, "g");

/** Applies the visible brand name to a UI string (no-op while the name is unchanged). */
export function withBrand(text: string, name: string = BRAND.name): string {
  return name === BRAND.catalogueName ? text : text.replace(WORD, name);
}
