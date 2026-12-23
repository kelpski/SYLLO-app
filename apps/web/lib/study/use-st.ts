"use client";

import { useMemo } from "react";
import { useLocale, useT } from "../i18n/client";
import type { Translate } from "../i18n/core";
import { createStudyTranslator } from "./i18n";

/** Client translator for the study environment (see `lib/study/i18n.ts`). */
export function useST(): Translate {
  const locale = useLocale();
  const t = useT();
  return useMemo(() => createStudyTranslator(locale, t), [locale, t]);
}
