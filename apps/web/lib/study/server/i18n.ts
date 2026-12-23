import "server-only";

import { getT } from "../../i18n/server";
import { createStudyTranslator } from "../i18n";

/** Server translator for study pages (metadata titles). */
export async function getST() {
  const { locale, t } = await getT();
  return { locale, st: createStudyTranslator(locale, t) };
}
