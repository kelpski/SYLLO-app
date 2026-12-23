import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import type { Locale } from "./core";

/**
 * Feature catalogues owned by other teams, merged when present:
 *   messages/study.{en,lv}.json  (study environment)
 * Missing or invalid files are ignored, so the app never fails because of them.
 */
const OVERLAY_FILES = ["study"] as const;

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  for (const [k, v] of Object.entries(source)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      target[k] = deepMerge((target[k] as Record<string, unknown>) ?? {}, v as Record<string, unknown>);
    } else target[k] = v;
  }
  return target;
}

export const loadMessageOverlay = cache(async (locale: Locale): Promise<Record<string, unknown>> => {
  const merged: Record<string, unknown> = {};
  for (const name of OVERLAY_FILES) {
    try {
      const raw = await readFile(path.join(process.cwd(), "messages", `${name}.${locale}.json`), "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") deepMerge(merged, parsed as Record<string, unknown>);
    } catch {
      // not present (yet) or unreadable
    }
  }
  return merged;
});
