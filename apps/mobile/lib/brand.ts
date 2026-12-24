/**
 * The one place the visible app name lives for UI strings. The product is Zerrlo (was Syllo).
 * Shared catalogue strings that still say "Syllo" are rewritten to `BRAND.name` at lookup time
 * by `lib/i18n/translate.ts`; the mobile catalogue already says Zerrlo. Not covered here: `app.config.ts`
 * (launcher name, bundle ids, scheme) and the widgets' literal fallback text (serialised layouts).
 */
export const BRAND = {
  /** Old name still present in shared catalogue strings. */
  catalogueName: "Syllo",
  /** Visible name. */
  name: "Zerrlo",
  /** Deep-link scheme; legacy `syllo://` links are still accepted (lib/deepLinks.ts). */
  scheme: "zerrlo",
} as const;

const WORD = new RegExp(`\\b${BRAND.catalogueName}\\b`, "g");

/** Applies the visible brand name to a UI string (no-op while the name is unchanged). */
export function withBrand(text: string, name: string = BRAND.name): string {
  return name === BRAND.catalogueName ? text : text.replace(WORD, name);
}
