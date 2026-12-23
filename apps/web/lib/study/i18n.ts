/**
 * Study-environment translations. Keys live in `messages/study.{en,lv}.json` under the single
 * top-level namespace `studyEnv`, so they can be merged into the app catalogue without clashing.
 *
 * `createStudyTranslator` looks a key up in the study catalogue first (`studyEnv.<key>`), then
 * falls back to the app translator (shared catalogue: `common.*`, `ai.*` …). This keeps the
 * study pages fully translated whether or not the app loader merges the study catalogue yet.
 */
import { IntlMessageFormat } from "intl-messageformat";
import studyEn from "../../messages/study.en.json";
import studyLv from "../../messages/study.lv.json";
import { intlLocale, type Locale, type Translate, type TranslateVars } from "../i18n/core";

export const STUDY_NAMESPACE = "studyEnv";

export const STUDY_MESSAGES: Record<Locale, unknown> = { en: studyEn, lv: studyLv };

function lookup(tree: unknown, key: string): string | undefined {
  let node: unknown = tree;
  for (const part of key.split(".")) {
    if (node && typeof node === "object" && part in (node as Record<string, unknown>)) node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === "string" ? node : undefined;
}

export function studyMessage(locale: Locale, key: string): string | undefined {
  return lookup(STUDY_MESSAGES[locale], `${STUDY_NAMESPACE}.${key}`);
}

const cache = new Map<string, IntlMessageFormat | null>();

function format(locale: Locale, key: string, message: string, vars?: TranslateVars): string {
  const cacheKey = `${locale}\u0000${key}`;
  let compiled = cache.get(cacheKey);
  if (compiled === undefined) {
    try {
      compiled = new IntlMessageFormat(message, intlLocale[locale], undefined, { ignoreTag: true });
    } catch {
      compiled = null;
    }
    cache.set(cacheKey, compiled);
  }
  if (!compiled) return message;
  try {
    const out = compiled.format(vars as Record<string, string | number | boolean | Date | null | undefined>);
    return Array.isArray(out) ? out.join("") : String(out);
  } catch {
    return message;
  }
}

/** Translator for study keys (`materials.title`), falling back to app keys (`common.actions.save`). */
export function createStudyTranslator(locale: Locale, fallback: Translate): Translate {
  return (key, vars) => {
    const own = studyMessage(locale, key);
    if (own !== undefined) return format(locale, key, own, vars);
    const en = studyMessage("en", key);
    if (en !== undefined) return format("en", key, en, vars);
    return fallback(key, vars);
  };
}
