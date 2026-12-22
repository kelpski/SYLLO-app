import {
  Atom, Book, BookA, BookOpen, Brain, Calculator, Camera, ChartLine, Code, CodeXml, Dna, Drama, Dumbbell, Earth,
  EighthNotes, FlaskConical, Globe, GraduationCap, HeartPulse, Landmark, Languages, Leaf, Lightbulb, Map, Microscope,
  Monitor, Music, Palette, PenTool, Ruler, Sigma, Speech, TrendingUp, Trophy, Users, type LucideIcon,
} from "lucide-react";
import {
  SUBJECT_BASE_COLORS,
  SUBJECT_COLOR_KEYS,
  isSubjectColorKey,
  subjectColorFor,
  subjectIconFor,
  type SubjectColorKey,
} from "@syllo/design-tokens";

/** Icons offered in the subject icon picker (lucide names, PascalCase). */
export const SUBJECT_ICONS: Record<string, LucideIcon> = {
  Calculator, Sigma, BookA, Languages, Speech, BookOpen, Book, Dna, Leaf, Microscope, Atom, FlaskConical, ChartLine,
  TrendingUp, Landmark, Globe, Earth, Map, Monitor, CodeXml, Code, Dumbbell, Trophy, Music, EighthNotes, Palette,
  PenTool, Camera, Drama, Ruler, Users, Brain, HeartPulse, Lightbulb, GraduationCap,
};

/** "book-open" / "bookOpen" / "BookOpen" → "BookOpen". */
export function normalizeIconName(name: string | null | undefined): string {
  if (!name) return "Book";
  return name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join("");
}

export function iconComponent(name: string | null | undefined): LucideIcon {
  return SUBJECT_ICONS[normalizeIconName(name)] ?? Book;
}

/** The database stores hex colours; the design system works with colour keys. */
export function colorKeyToHex(key: SubjectColorKey): string {
  return SUBJECT_BASE_COLORS[key];
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Nearest palette key for a stored hex (exact match first). Works for imported colours too. */
export function hexToColorKey(hex: string | null | undefined, fallbackName = ""): SubjectColorKey {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return subjectColorFor(fallbackName);
  if (isSubjectColorKey(hex)) return hex;
  const target = rgb(hex);
  let best: SubjectColorKey = "indigo";
  let bestDist = Infinity;
  for (const key of SUBJECT_COLOR_KEYS) {
    const c = rgb(SUBJECT_BASE_COLORS[key]);
    const dist = (c[0] - target[0]) ** 2 + (c[1] - target[1]) ** 2 + (c[2] - target[2]) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = key;
    }
  }
  return best;
}

/** Default appearance for a new subject by name. */
export function defaultAppearance(name: string): { color: string; icon: string } {
  return { color: colorKeyToHex(subjectColorFor(name)), icon: subjectIconFor(name) };
}

/** Latvian secondary-school subjects offered in onboarding. */
export const LV_DEFAULT_SUBJECTS = [
  "Matemātika",
  "Latviešu valoda",
  "Literatūra",
  "Angļu valoda",
  "Bioloģija",
  "Fizika",
  "Ķīmija",
  "Vēsture",
  "Ekonomika",
  "Datorika",
  "Ģeogrāfija",
  "Sports un veselība",
  "Krievu valoda",
  "Vācu valoda",
  "Sociālās zinības",
  "Programmēšana",
  "Vizuālā māksla",
  "Mūzika",
  "Dizains un tehnoloģijas",
  "Filozofija",
] as const;
