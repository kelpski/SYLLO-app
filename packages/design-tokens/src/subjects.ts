/**
 * Subject colour palette and default subject → colour/icon suggestions.
 *
 * Each subject colour has a `base` hue plus derived, contrast-checked variants per theme:
 * - `solid`  — chips, dots, calendar blocks
 * - `onSolid` — text/icon colour on `solid` (AA)
 * - `soft`   — tinted background for subject chips / event blocks
 * - `text`   — subject-hued text that is AA on `soft` and on cards
 */
import { bestForeground, ensureContrast, mix, WCAG } from "./contrast";
import { themes, type ThemeName } from "./colors";

export const SUBJECT_COLOR_KEYS = [
  "indigo",
  "violet",
  "orchid",
  "rose",
  "coral",
  "tangerine",
  "amber",
  "lime",
  "green",
  "teal",
  "cyan",
  "sky",
  "blue",
  "slate",
  "sand",
] as const;
export type SubjectColorKey = (typeof SUBJECT_COLOR_KEYS)[number];

/** Base hues: harmonious (similar chroma), evenly spread, distinct from one another. */
export const SUBJECT_BASE_COLORS: Record<SubjectColorKey, string> = {
  indigo: "#6366F1",
  violet: "#8B5CF6",
  orchid: "#C065E6",
  rose: "#E9579B",
  coral: "#F2626B",
  tangerine: "#F38140",
  amber: "#E9A825",
  lime: "#8CBF26",
  green: "#2FB672",
  teal: "#1AAE9F",
  cyan: "#1CB0CF",
  sky: "#3B9EF0",
  blue: "#4F7BF0",
  slate: "#7A869C",
  sand: "#B38B5D",
};

export interface SubjectColorVariant {
  solid: string;
  onSolid: string;
  soft: string;
  text: string;
  border: string;
}

export interface SubjectColor {
  key: SubjectColorKey;
  base: string;
  light: SubjectColorVariant;
  dark: SubjectColorVariant;
}

function deriveVariant(base: string, theme: ThemeName): SubjectColorVariant {
  const t = themes[theme];
  const solid = theme === "light" ? base : mix(base, "#FFFFFF", 0.06);
  const soft = theme === "light" ? mix(base, t.card, 0.88) : mix(base, t.card, 0.78);
  const text = ensureContrast(base, [soft, t.card, t.background], WCAG.AA_TEXT);
  const onSolid = bestForeground(solid, ["#FFFFFF", "#0B1020"]);
  const border = theme === "light" ? mix(base, t.card, 0.6) : mix(base, t.card, 0.5);
  return { solid, onSolid, soft, text, border };
}

export const subjectColors: Record<SubjectColorKey, SubjectColor> = Object.fromEntries(
  SUBJECT_COLOR_KEYS.map((key) => {
    const base = SUBJECT_BASE_COLORS[key];
    return [key, { key, base, light: deriveVariant(base, "light"), dark: deriveVariant(base, "dark") }];
  }),
) as Record<SubjectColorKey, SubjectColor>;

export function isSubjectColorKey(value: unknown): value is SubjectColorKey {
  return typeof value === "string" && (SUBJECT_COLOR_KEYS as readonly string[]).includes(value);
}

/* ----------------------------------------------------------------------------------------- */
/* Default suggestions for common subjects (Latvian + English names).                         */
/* Icon names are lucide component names (PascalCase), valid for lucide-react and             */
/* lucide-react-native. The ui package test verifies they exist.                              */
/* ----------------------------------------------------------------------------------------- */

export interface SubjectPreset {
  id: string;
  color: SubjectColorKey;
  icon: string;
  /** Normalised aliases (lower-case, no diacritics). */
  aliases: readonly string[];
}

export const SUBJECT_PRESETS: readonly SubjectPreset[] = [
  { id: "mathematics", color: "indigo", icon: "Calculator", aliases: ["matematika", "math", "maths", "mathematics", "algebra", "geometrija", "geometry"] },
  { id: "latvian", color: "coral", icon: "BookA", aliases: ["latviesu valoda", "latviesu", "latvian", "latvian language"] },
  { id: "english", color: "blue", icon: "Languages", aliases: ["anglu valoda", "anglu", "english", "english language"] },
  { id: "biology", color: "green", icon: "Dna", aliases: ["biologija", "biology"] },
  { id: "physics", color: "violet", icon: "Atom", aliases: ["fizika", "physics"] },
  { id: "chemistry", color: "teal", icon: "FlaskConical", aliases: ["kimija", "chemistry"] },
  { id: "literature", color: "rose", icon: "BookOpen", aliases: ["literatura", "literature"] },
  { id: "economics", color: "amber", icon: "ChartLine", aliases: ["ekonomika", "economics", "business", "uznemejdarbiba"] },
  { id: "history", color: "sand", icon: "Landmark", aliases: ["vesture", "history", "latvijas vesture", "pasaules vesture", "latvijas un pasaules vesture"] },
  { id: "computing", color: "sky", icon: "Monitor", aliases: ["datorika", "informatika", "computing", "computer science", "ict", "it"] },
  { id: "programming", color: "cyan", icon: "CodeXml", aliases: ["programmesana", "programming", "coding"] },
  { id: "sport", color: "lime", icon: "Dumbbell", aliases: ["sports", "sport", "sports un veseliba", "pe", "physical education"] },
  { id: "music", color: "orchid", icon: "EighthNotes", aliases: ["muzika", "music"] },
  { id: "visual_art", color: "tangerine", icon: "Palette", aliases: ["vizuala maksla", "maksla", "art", "visual art", "visual arts"] },
  { id: "geography", color: "teal", icon: "Earth", aliases: ["geografija", "geography"] },
  { id: "russian", color: "slate", icon: "Speech", aliases: ["krievu valoda", "krievu", "russian"] },
  { id: "german", color: "amber", icon: "Speech", aliases: ["vacu valoda", "vacu", "german"] },
  { id: "french", color: "blue", icon: "Speech", aliases: ["francu valoda", "francu", "french"] },
  { id: "social_studies", color: "orchid", icon: "Users", aliases: ["socialas zinibas", "socialas zinibas un vesture", "social studies", "civics", "politika un tiesibas"] },
  { id: "design_technology", color: "tangerine", icon: "Ruler", aliases: ["dizains un tehnologijas", "design and technology", "tehnologijas", "technology"] },
  { id: "science", color: "green", icon: "Microscope", aliases: ["dabaszinibas", "science", "natural science"] },
  { id: "philosophy", color: "violet", icon: "Brain", aliases: ["filozofija", "philosophy", "psihologija", "psychology"] },
  { id: "health", color: "coral", icon: "HeartPulse", aliases: ["veseliba", "health", "health education"] },
  { id: "theatre", color: "rose", icon: "Drama", aliases: ["teatra maksla", "teatris", "drama", "theatre", "theater"] },
] as const;

/** Lower-case, trim, collapse whitespace and strip diacritics (ā→a, ķ→k, š→s …). */
export function normalizeSubjectName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const presetByAlias = new Map<string, SubjectPreset>();
for (const preset of SUBJECT_PRESETS) for (const alias of preset.aliases) presetByAlias.set(alias, preset);

/** Find the preset for a subject name, e.g. "Latviešu valoda" or "Matemātika II". */
export function findSubjectPreset(name: string): SubjectPreset | undefined {
  const normalized = normalizeSubjectName(name);
  if (!normalized) return undefined;
  const exact = presetByAlias.get(normalized);
  if (exact) return exact;
  // Strip trailing level markers like "ii", "2", "padzilinata"/"advanced".
  const stripped = normalized.replace(/\s+(i{1,3}|iv|\d+|padzilinata|padzilinatais kurss|advanced|basic|pamatkurss)$/u, "");
  const byStripped = presetByAlias.get(stripped);
  if (byStripped) return byStripped;
  // Longest alias that is a prefix of the name (e.g. "latviesu valoda un literatura").
  let best: SubjectPreset | undefined;
  let bestLen = 0;
  for (const [alias, preset] of presetByAlias) {
    if (alias.length > bestLen && alias.length >= 4 && (normalized === alias || normalized.startsWith(`${alias} `))) {
      best = preset;
      bestLen = alias.length;
    }
  }
  return best;
}

/** FNV-1a 32-bit hash — stable across platforms and runs. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic default colour for a subject name: preset if known, otherwise hashed. */
export function subjectColorFor(name: string): SubjectColorKey {
  const preset = findSubjectPreset(name);
  if (preset) return preset.color;
  const normalized = normalizeSubjectName(name);
  // Exclude "slate" from hashed picks — it's neutral and reads as "no subject".
  const pool = SUBJECT_COLOR_KEYS.filter((k) => k !== "slate");
  return pool[hashString(normalized) % pool.length] ?? "indigo";
}

/** Default lucide icon name for a subject name (falls back to a neutral book). */
export function subjectIconFor(name: string): string {
  return findSubjectPreset(name)?.icon ?? DEFAULT_SUBJECT_ICON;
}

export const DEFAULT_SUBJECT_ICON = "Book";

/** Every icon name referenced by presets (used by the ui package to verify lucide exports). */
export const SUBJECT_ICON_NAMES: readonly string[] = Array.from(
  new Set([...SUBJECT_PRESETS.map((p) => p.icon), DEFAULT_SUBJECT_ICON]),
);

export function subjectColor(key: SubjectColorKey, theme: ThemeName): SubjectColorVariant {
  return subjectColors[key][theme];
}
