/** Keyword heuristic for guessing a Zerrlo event_type from an imported calendar event. */
import type { EventType } from "@syllo/types";

function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

const RULES: Array<{ type: EventType; pattern: RegExp; confidence: number }> = [
  { type: "sports_training", confidence: 0.85, pattern: /(?<!\p{L})(trenin\p{L}*|training|practice|treniru\p{L}*|futbol\p{L}*|football|soccer|basketbol\p{L}*|basketball|volejbol\p{L}*|volleyball|hokej\p{L}*|hockey|peldes\p{L}*|peldet|swim\p{L}*|gym|sporta\s+zale|sporta\s+nodarb\p{L}*|dejas|dejo\p{L}*|dance|karate|dzudo|judo|tenis\p{L}*|tennis|vieglatlet\p{L}*|athletics|florbol\p{L}*|floorball|handbol\p{L}*|handball|ritenbrauk\p{L}*|cycling|skriesan\p{L}*|running|run club|yoga|joga|box\p{L}*|cinas|wrestling)(?!\p{L})/u },
  { type: "test_preparation", confidence: 0.75, pattern: /(?<!\p{L})(gatavosan\p{L}*|exam prep|test prep|revision|revise|atkartosan\p{L}*|konsultacij\p{L}*)(?!\p{L})/u },
  { type: "deadline", confidence: 0.75, pattern: /(?<!\p{L})(deadline|due|termin\p{L}*|iesniegt|nodot|nodosana|submission)(?!\p{L})/u },
  { type: "homework_session", confidence: 0.7, pattern: /(?<!\p{L})(homework|majasdarb\p{L}*|majas\s+darb\p{L}*|study session|macisan\p{L}*|macities)(?!\p{L})/u },
  { type: "school_lesson", confidence: 0.7, pattern: /(?<!\p{L})(stunda|stundas|lesson|class|lekcij\p{L}*|lecture|seminar\p{L}*|matematik\p{L}*|fizik\p{L}*|kimij\p{L}*|biologij\p{L}*|literatur\p{L}*|vestur\p{L}*|ekonomik\p{L}*|datorik\p{L}*|anglu\s+val\p{L}*|latviesu\s+val\p{L}*|skola)(?!\p{L})/u },
  { type: "travel", confidence: 0.75, pattern: /(?<!\p{L})(flight|lidojum\p{L}*|lidosta|airport|train|vilcien\p{L}*|autobus\p{L}*|bus|travel|celojum\p{L}*|brauciens|trip|ekskursij\p{L}*)(?!\p{L})/u },
  { type: "personal_appointment", confidence: 0.75, pattern: /(?<!\p{L})(arst\p{L}*|doctor|dentist|zobarst\p{L}*|appointment|vizit\p{L}*|frizier\p{L}*|haircut|orthodont\p{L}*|ortodont\p{L}*|terapij\p{L}*|therapy|dzimsanas\s+dien\p{L}*|birthday|meeting|tiksanas)(?!\p{L})/u },
  { type: "work", confidence: 0.7, pattern: /(?<!\p{L})(work shift|shift|mainas?|job|darba\s+maina|part-time|darbs\s+kafejnica|darba\s+laiks)(?!\p{L})/u },
  { type: "break", confidence: 0.7, pattern: /(?<!\p{L})(brivlaik\p{L}*|holiday\p{L}*|vacation|break|atvalinajum\p{L}*|svetku\s+dien\p{L}*|brivdien\p{L}*)(?!\p{L})/u },
  { type: "sleep", confidence: 0.8, pattern: /(?<!\p{L})(sleep|miegs|gulet)(?!\p{L})/u },
];

export interface EventTypeGuess {
  type: EventType;
  confidence: number;
  matched: string | null;
}

export function guessEventType(title: string, description?: string | null, location?: string | null): EventTypeGuess {
  const t = fold(title);
  for (const rule of RULES) {
    const m = rule.pattern.exec(t);
    if (m) return { type: rule.type, confidence: rule.confidence, matched: m[0] };
  }
  const rest = fold(`${description ?? ""} ${location ?? ""}`);
  for (const rule of RULES) {
    const m = rule.pattern.exec(rest);
    if (m) return { type: rule.type, confidence: Math.round(rule.confidence * 0.6 * 100) / 100, matched: m[0] };
  }
  return { type: "custom", confidence: 0.2, matched: null };
}
