/**
 * The one place the visible app name and slogan live for UI strings. The product is Werloo
 * (was Zerrlo, before that Syllo). Shared catalogue strings that still carry an old name are
 * rewritten to `BRAND.name` at lookup time by `lib/i18n/translate.ts`; the mobile catalogue
 * already says Werloo. Not covered here: `app.config.ts` (launcher name, bundle ids, scheme) and
 * the widgets' literal fallback text (serialised layouts).
 */
export const BRAND = {
  /** Old names that may still appear in shared catalogue strings. */
  legacyNames: ["Syllo", "Zerrlo"],
  /** Visible name. */
  name: "Werloo",
  /** Deep-link scheme; legacy `zerrlo://` and `syllo://` links are still accepted (lib/deepLinks.ts). */
  scheme: "werloo",
  slogan: { en: "Your school week, in one place.", lv: "Tava skolas nedēļa — vienuviet." },
} as const;

const OLD = new RegExp(`\\b(${BRAND.legacyNames.join("|")})\\b`, "g");

/** Applies the visible brand name to a UI string. */
export function withBrand(text: string, name: string = BRAND.name): string {
  return text.replace(OLD, name);
}
