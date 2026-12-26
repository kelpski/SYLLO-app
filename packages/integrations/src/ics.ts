/**
 * iCalendar (RFC 5545) parser, importer (with RRULE/EXDATE/RECURRENCE-ID expansion) and exporter.
 * Real implementation — no external service involved, so it is always available.
 */
import type { EventType } from "@syllo/types";
import { guessEventType } from "./eventType";
import type { ImportedCalendarEvent, MessageRef } from "./types";
import { isValidTimeZone } from "@syllo/utils";
import { addDaysIso, instantToWall, isoDate, wallTimeToInstant } from "./tz";

// ── Lexing ────────────────────────────────────────────────────────────────

export interface IcsProperty {
  name: string;
  params: Record<string, string>;
  value: string;
}

export interface IcsComponent {
  type: string;
  properties: IcsProperty[];
  components: IcsComponent[];
}

/** RFC 5545 §3.1: a CRLF followed by a single space or tab is a fold. Also tolerates bare LF. */
export function unfoldLines(text: string): string[] {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n")
    .filter((l) => l.trim().length > 0);
}

export function parseContentLine(line: string): IcsProperty | null {
  let i = 0;
  let inQuotes = false;
  let colon = -1;
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const segments: string[] = [];
  let cur = "";
  inQuotes = false;
  for (const ch of head) {
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === ";" && !inQuotes) {
      segments.push(cur);
      cur = "";
    } else cur += ch;
  }
  segments.push(cur);
  const name = segments.shift()!.trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const seg of segments) {
    const eq = seg.indexOf("=");
    if (eq < 0) continue;
    params[seg.slice(0, eq).trim().toUpperCase()] = seg.slice(eq + 1).trim().replace(/^"(.*)"$/, "$1");
  }
  return { name, params, value };
}

export function parseIcs(text: string): IcsComponent {
  const root: IcsComponent = { type: "ROOT", properties: [], components: [] };
  const stack: IcsComponent[] = [root];
  for (const line of unfoldLines(text)) {
    const prop = parseContentLine(line);
    if (!prop) continue;
    if (prop.name === "BEGIN") {
      const comp: IcsComponent = { type: prop.value.trim().toUpperCase(), properties: [], components: [] };
      stack[stack.length - 1]!.components.push(comp);
      stack.push(comp);
    } else if (prop.name === "END") {
      if (stack.length > 1 && stack[stack.length - 1]!.type === prop.value.trim().toUpperCase()) stack.pop();
    } else {
      stack[stack.length - 1]!.properties.push(prop);
    }
  }
  return root;
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

const prop = (c: IcsComponent, name: string) => c.properties.find((p) => p.name === name);
const props = (c: IcsComponent, name: string) => c.properties.filter((p) => p.name === name);

// ── Time zones ────────────────────────────────────────────────────────────

const WINDOWS_ZONES: Record<string, string> = {
  "FLE Standard Time": "Europe/Riga",
  "E. Europe Standard Time": "Europe/Chisinau",
  "GTB Standard Time": "Europe/Bucharest",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central European Standard Time": "Europe/Warsaw",
  "Central Europe Standard Time": "Europe/Budapest",
  "Romance Standard Time": "Europe/Paris",
  "GMT Standard Time": "Europe/London",
  "Russian Standard Time": "Europe/Moscow",
  "UTC": "UTC",
  "Coordinated Universal Time": "UTC",
  "Eastern Standard Time": "America/New_York",
  "Central Standard Time": "America/Chicago",
  "Pacific Standard Time": "America/Los_Angeles",
};

export function resolveTzid(tzid: string | undefined, fallback: string): { tz: string; known: boolean } {
  if (!tzid) return { tz: fallback, known: true };
  const clean = tzid.replace(/^"|"$/g, "").trim();
  if (isValidTimeZone(clean) && clean.includes("/")) return { tz: clean, known: true };
  if (clean.toUpperCase() === "UTC" || clean.toUpperCase() === "GMT") return { tz: "UTC", known: true };
  const win = WINDOWS_ZONES[clean];
  if (win) return { tz: win, known: true };
  const m = clean.match(/([A-Za-z_]+\/[A-Za-z_+\-]+(?:\/[A-Za-z_+\-]+)?)$/);
  if (m && isValidTimeZone(m[1]!)) return { tz: m[1]!, known: true };
  return { tz: fallback, known: false };
}

// ── Values ────────────────────────────────────────────────────────────────

export type IcsTime =
  | { kind: "date"; date: string }
  | { kind: "datetime"; instant: Date; tz: string; utc: boolean; floating: boolean };

interface TimeCtx {
  calendarTz: string;
  warn: (w: MessageRef) => void;
}

export function parseIcsTime(p: IcsProperty, ctx: TimeCtx): IcsTime | null {
  return parseIcsTimeValue(p.value.trim(), p.params, ctx);
}

function parseIcsTimeValue(v: string, params: Record<string, string>, ctx: TimeCtx): IcsTime | null {
  const dm = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dm || params.VALUE === "DATE") {
    if (!dm) return null;
    return { kind: "date", date: `${dm[1]}-${dm[2]}-${dm[3]}` };
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number) as [number, number, number, number, number, number];
  if (m[7]) return { kind: "datetime", instant: new Date(Date.UTC(y, mo - 1, d, h, mi, s)), tz: "UTC", utc: true, floating: false };
  if (params.TZID) {
    const r = resolveTzid(params.TZID, ctx.calendarTz);
    if (!r.known) ctx.warn({ key: "integrations.ics.warnings.unknownTimezone", params: { tzid: params.TZID } });
    return { kind: "datetime", instant: wallTimeToInstant(y, mo, d, h, mi, s, r.tz), tz: r.tz, utc: false, floating: false };
  }
  // Floating time: interpreted in the calendar's / student's time zone.
  return { kind: "datetime", instant: wallTimeToInstant(y, mo, d, h, mi, s, ctx.calendarTz), tz: ctx.calendarTz, utc: false, floating: true };
}

/** RFC 5545 duration → nominal days + exact milliseconds. */
export function parseDuration(value: string): { days: number; ms: number; negative: boolean } | null {
  const m = value.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const weeks = Number(m[2] ?? 0);
  const days = Number(m[3] ?? 0) + weeks * 7;
  const ms = (Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) * 1000;
  return { days, ms, negative: m[1] === "-" };
}

// ── Recurrence ────────────────────────────────────────────────────────────

export type Frequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
const WEEKDAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

export interface RRule {
  freq: Frequency;
  interval: number;
  count: number | null;
  until: IcsTime | null;
  /** weekday 1..7 with optional ordinal (e.g. -1 = last). */
  byDay: Array<{ weekday: number; ordinal: number | null }>;
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  unsupported: string[];
}

export function parseRRule(value: string, ctx: TimeCtx): RRule | null {
  const parts = Object.fromEntries(
    value.split(";").map((kv) => {
      const [k, v] = kv.split("=");
      return [k!.trim().toUpperCase(), (v ?? "").trim()];
    }),
  ) as Record<string, string>;
  const freq = parts.FREQ as Frequency;
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return null;
  const nums = (s: string | undefined) => (s ? s.split(",").map(Number).filter((n) => Number.isFinite(n) && n !== 0) : []);
  const byDay = (parts.BYDAY ? parts.BYDAY.split(",") : [])
    .map((d) => d.trim().toUpperCase().match(/^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({ weekday: WEEKDAY_CODES.indexOf(m[2] as (typeof WEEKDAY_CODES)[number]) + 1, ordinal: m[1] ? Number(m[1]) : null }));
  const unsupported = ["BYYEARDAY", "BYWEEKNO", "BYHOUR", "BYMINUTE", "BYSECOND"].filter((k) => k in parts);
  if (["SECONDLY", "MINUTELY", "HOURLY"].includes(parts.FREQ ?? "")) unsupported.push("FREQ");
  return {
    freq,
    interval: Math.max(1, Number(parts.INTERVAL ?? 1) || 1),
    count: parts.COUNT ? Math.max(0, Number(parts.COUNT)) : null,
    until: parts.UNTIL ? parseIcsTimeValue(parts.UNTIL, {}, ctx) : null,
    byDay,
    byMonthDay: nums(parts.BYMONTHDAY),
    byMonth: nums(parts.BYMONTH),
    bySetPos: nums(parts.BYSETPOS),
    unsupported,
  };
}

const DAY_MS = 86_400_000;
const dayNum = (y: number, mo: number, d: number) => Math.floor(Date.UTC(y, mo - 1, d) / DAY_MS);
function fromDayNum(n: number): { y: number; mo: number; d: number; wd: number } {
  const dt = new Date(n * DAY_MS);
  const wd = dt.getUTCDay();
  return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: wd === 0 ? 7 : wd };
}
const daysInMonth = (y: number, mo: number) => new Date(Date.UTC(y, mo, 0)).getUTCDate();

function applySetPos(days: number[], setPos: number[]): number[] {
  if (setPos.length === 0) return days;
  const sorted = [...days].sort((a, b) => a - b);
  return setPos.map((p) => (p > 0 ? sorted[p - 1] : sorted[sorted.length + p])).filter((d): d is number => d !== undefined);
}

function monthDays(y: number, mo: number, rule: RRule, defaultDay: number): number[] {
  const dim = daysInMonth(y, mo);
  let days: number[] = [];
  if (rule.byMonthDay.length) {
    days = rule.byMonthDay.map((md) => (md > 0 ? md : dim + md + 1)).filter((d) => d >= 1 && d <= dim);
  }
  if (rule.byDay.length) {
    const fromByDay: number[] = [];
    for (const { weekday, ordinal } of rule.byDay) {
      const matches: number[] = [];
      for (let d = 1; d <= dim; d++) if (fromDayNum(dayNum(y, mo, d)).wd === weekday) matches.push(d);
      if (ordinal === null) fromByDay.push(...matches);
      else {
        const pick = ordinal > 0 ? matches[ordinal - 1] : matches[matches.length + ordinal];
        if (pick !== undefined) fromByDay.push(pick);
      }
    }
    days = rule.byMonthDay.length ? days.filter((d) => fromByDay.includes(d)) : fromByDay;
  }
  if (!rule.byMonthDay.length && !rule.byDay.length) days = defaultDay <= dim ? [defaultDay] : [];
  return applySetPos([...new Set(days)], rule.bySetPos).map((d) => dayNum(y, mo, d));
}

/**
 * Yields candidate occurrence day numbers (local wall dates) in ascending order, starting at
 * the DTSTART date. Time of day is taken from DTSTART by the caller.
 */
export function* recurrenceDays(rule: RRule, start: { y: number; mo: number; d: number; wd: number }, maxPeriods = 5_000): Generator<number> {
  const startDay = dayNum(start.y, start.mo, start.d);
  const monthOk = (mo: number) => rule.byMonth.length === 0 || rule.byMonth.includes(mo);
  for (let p = 0; p < maxPeriods; p++) {
    let days: number[] = [];
    switch (rule.freq) {
      case "DAILY": {
        const n = startDay + p * rule.interval;
        const f = fromDayNum(n);
        const dayOk = rule.byDay.length === 0 || rule.byDay.some((b) => b.weekday === f.wd);
        const mdOk = rule.byMonthDay.length === 0 || rule.byMonthDay.includes(f.d) || rule.byMonthDay.includes(f.d - daysInMonth(f.y, f.mo) - 1);
        if (monthOk(f.mo) && dayOk && mdOk) days = [n];
        break;
      }
      case "WEEKLY": {
        const weekStart = startDay - (start.wd - 1) + p * 7 * rule.interval; // Monday (WKST=MO)
        const wds = rule.byDay.length ? rule.byDay.map((b) => b.weekday) : [start.wd];
        days = applySetPos(
          [...new Set(wds)].map((wd) => weekStart + wd - 1).filter((n) => monthOk(fromDayNum(n).mo)),
          rule.bySetPos,
        );
        break;
      }
      case "MONTHLY": {
        const total = start.mo - 1 + p * rule.interval;
        const y = start.y + Math.floor(total / 12);
        const mo = (total % 12) + 1;
        if (monthOk(mo)) days = monthDays(y, mo, rule, start.d);
        break;
      }
      case "YEARLY": {
        const y = start.y + p * rule.interval;
        const months = rule.byMonth.length ? rule.byMonth : [start.mo];
        for (const mo of [...months].sort((a, b) => a - b)) {
          const r = rule.byDay.length || rule.byMonthDay.length ? rule : { ...rule, bySetPos: [] };
          days.push(...monthDays(y, mo, r, start.d));
        }
        break;
      }
    }
    for (const n of days.sort((a, b) => a - b)) if (n >= startDay) yield n;
  }
}

// ── Import ────────────────────────────────────────────────────────────────

export interface IcsImportOptions {
  /** Only instances overlapping [from, to) are returned (ISO instants). */
  range: { from: string; to: string };
  /** Student's zone, used for floating times and unknown TZIDs. */
  defaultTimezone: string;
  /** Safety cap for expanded instances (default 2000). */
  maxInstances?: number;
}

export interface IcsImportResult {
  calendarName: string | null;
  calendarTimezone: string;
  events: ImportedCalendarEvent[];
  warnings: MessageRef[];
  stats: { vevents: number; instances: number; skipped: number };
}

function compactKey(t: IcsTime): string {
  return t.kind === "date" ? t.date.replace(/-/g, "") : t.instant.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

interface ParsedVEvent {
  comp: IcsComponent;
  uid: string;
  start: IcsTime;
  end: IcsTime | null;
  duration: { days: number; ms: number } | null;
  recurrenceId: IcsTime | null;
  status: ImportedCalendarEvent["status"];
  title: string;
  description: string | null;
  location: string | null;
  version: string | null;
  url: string | null;
}

export function importIcs(text: string, options: IcsImportOptions): IcsImportResult {
  const warnings: MessageRef[] = [];
  const warnKeys = new Set<string>();
  const warn = (w: MessageRef) => {
    const k = `${w.key}:${JSON.stringify(w.params ?? {})}`;
    if (!warnKeys.has(k)) {
      warnKeys.add(k);
      warnings.push(w);
    }
  };
  const root = parseIcs(text);
  const cal = root.components.find((c) => c.type === "VCALENDAR");
  if (!cal) {
    return { calendarName: null, calendarTimezone: options.defaultTimezone, events: [], warnings: [{ key: "integrations.ics.warnings.notCalendar" }], stats: { vevents: 0, instances: 0, skipped: 0 } };
  }
  const xwr = prop(cal, "X-WR-TIMEZONE")?.value.trim();
  const calendarTz = xwr ? resolveTzid(xwr, options.defaultTimezone).tz : options.defaultTimezone;
  const ctx: TimeCtx = { calendarTz, warn };
  const rangeFrom = Date.parse(options.range.from);
  const rangeTo = Date.parse(options.range.to);
  const maxInstances = options.maxInstances ?? 2_000;

  const vevents = cal.components.filter((c) => c.type === "VEVENT");
  let skipped = 0;
  const parsed: ParsedVEvent[] = [];
  for (const comp of vevents) {
    const dtstart = prop(comp, "DTSTART");
    const start = dtstart ? parseIcsTime(dtstart, ctx) : null;
    if (!start) {
      skipped++;
      warn({ key: "integrations.ics.warnings.missingStart" });
      continue;
    }
    const dtend = prop(comp, "DTEND");
    const dur = prop(comp, "DURATION");
    const title = unescapeText(prop(comp, "SUMMARY")?.value ?? "").trim();
    const uidRaw = prop(comp, "UID")?.value.trim();
    const rid = prop(comp, "RECURRENCE-ID");
    const status = (prop(comp, "STATUS")?.value.trim().toUpperCase() ?? "CONFIRMED") as string;
    const seq = prop(comp, "SEQUENCE")?.value.trim();
    const lastMod = prop(comp, "LAST-MODIFIED")?.value.trim();
    const parsedDur = dur ? parseDuration(dur.value) : null;
    parsed.push({
      comp,
      uid: uidRaw || `nouid-${fnv(`${title}|${dtstart!.value}`)}`,
      start,
      end: dtend ? parseIcsTime(dtend, ctx) : null,
      duration: parsedDur && !parsedDur.negative ? { days: parsedDur.days, ms: parsedDur.ms } : null,
      recurrenceId: rid ? parseIcsTime(rid, ctx) : null,
      status: status === "CANCELLED" ? "cancelled" : status === "TENTATIVE" ? "tentative" : "confirmed",
      title: title || "(untitled)",
      description: prop(comp, "DESCRIPTION") ? unescapeText(prop(comp, "DESCRIPTION")!.value).trim() || null : null,
      location: prop(comp, "LOCATION") ? unescapeText(prop(comp, "LOCATION")!.value).trim() || null : null,
      version: seq || lastMod ? [seq ?? "", lastMod ?? ""].join("|") : null,
      url: prop(comp, "URL")?.value.trim() || null,
    });
  }

  // Overrides keyed by uid + recurrence key.
  const overrides = new Map<string, ParsedVEvent>();
  for (const ev of parsed) if (ev.recurrenceId) overrides.set(`${ev.uid}::${compactKey(ev.recurrenceId)}`, ev);

  const events: ImportedCalendarEvent[] = [];
  let instances = 0;

  const emit = (ev: ParsedVEvent, start: IcsTime, recurrenceKey: string | null, isInstance: boolean) => {
    const out = buildEvent(ev, start, recurrenceKey, isInstance);
    if (!out) return;
    if (out.status === "cancelled") return;
    const s = out.allDay ? Date.parse(`${out.startDate}T00:00:00Z`) : Date.parse(out.start!);
    const e = out.allDay ? Date.parse(`${out.endDate}T00:00:00Z`) : Date.parse(out.end!);
    // All-day events compare on calendar dates in UTC midnight terms (good enough for range filtering).
    if (e <= rangeFrom || s >= rangeTo) return;
    events.push(out);
  };

  for (const ev of parsed) {
    if (ev.recurrenceId) continue; // handled via master expansion / standalone below
    const rruleProp = prop(ev.comp, "RRULE");
    if (!rruleProp) {
      emit(ev, ev.start, null, false);
      continue;
    }
    const rule = parseRRule(rruleProp.value, ctx);
    if (!rule) {
      warn({ key: "integrations.ics.warnings.unsupportedRecurrence", params: { title: ev.title } });
      emit(ev, ev.start, null, false);
      continue;
    }
    if (rule.unsupported.length) warn({ key: "integrations.ics.warnings.unsupportedRecurrence", params: { title: ev.title } });
    if (ev.status === "cancelled") continue;

    const exdates = new Set<string>();
    for (const ex of props(ev.comp, "EXDATE")) {
      for (const v of ex.value.split(",")) {
        const t = parseIcsTimeValue(v.trim(), ex.params, ctx);
        if (t) exdates.add(compactKey(t));
        if (t?.kind === "date") exdates.add(`date:${t.date}`);
      }
    }
    const rdates: IcsTime[] = [];
    for (const rd of props(ev.comp, "RDATE")) {
      for (const v of rd.value.split(",")) {
        const t = parseIcsTimeValue(v.trim(), rd.params, ctx);
        if (t) rdates.push(t);
      }
    }

    const tz = ev.start.kind === "datetime" ? ev.start.tz : calendarTz;
    const wall = ev.start.kind === "datetime" ? instantToWall(ev.start.instant, tz) : null;
    const startDate = ev.start.kind === "date" ? ev.start.date : isoDate(wall!.y, wall!.mo, wall!.d);
    const [sy, smo, sd] = startDate.split("-").map(Number) as [number, number, number];
    const startParts = fromDayNum(dayNum(sy, smo, sd));
    let count = 0;
    let produced = 0;
    const seenKeys = new Set<string>();
    const handleOccurrence = (occ: IcsTime): "continue" | "stop" => {
      const key = compactKey(occ);
      if (seenKeys.has(key)) return "continue";
      seenKeys.add(key);
      const occMs = occ.kind === "date" ? Date.parse(`${occ.date}T00:00:00Z`) : occ.instant.getTime();
      if (occMs >= rangeTo) return "stop";
      const excluded = exdates.has(key) || (occ.kind === "datetime" && exdates.has(`date:${isoDateInTz(occ.instant, tz)}`));
      if (!excluded) {
        const override = overrides.get(`${ev.uid}::${key}`);
        if (override) {
          emit(override, override.start, key, true);
          overrides.delete(`${ev.uid}::${key}`);
        } else emit(ev, occ, key, true);
        produced++;
      }
      return "continue";
    };

    for (const n of recurrenceDays(rule, startParts)) {
      if (rule.count !== null && count >= rule.count) break;
      const f = fromDayNum(n);
      const occ: IcsTime =
        ev.start.kind === "date"
          ? { kind: "date", date: isoDate(f.y, f.mo, f.d) }
          : { kind: "datetime", instant: wallTimeToInstant(f.y, f.mo, f.d, wall!.h, wall!.mi, wall!.s, tz), tz, utc: ev.start.utc, floating: ev.start.floating };
      if (rule.until) {
        const untilMs = rule.until.kind === "date" ? Date.parse(`${addDaysIso(rule.until.date, 1)}T00:00:00Z`) - 1 : rule.until.instant.getTime();
        const occMs = occ.kind === "date" ? Date.parse(`${occ.date}T00:00:00Z`) : occ.instant.getTime();
        if (occMs > untilMs) break;
      }
      count++;
      if (handleOccurrence(occ) === "stop") break;
      if (produced >= maxInstances) {
        warn({ key: "integrations.ics.warnings.tooManyInstances", params: { title: ev.title } });
        break;
      }
    }
    for (const rd of rdates) handleOccurrence(rd);
    instances += produced;
  }

  // Overrides whose master was not found / not expanded (e.g. moved into range).
  for (const [key, ov] of overrides) {
    const recurrenceKey = key.slice(key.indexOf("::") + 2);
    emit(ov, ov.start, recurrenceKey, true);
  }

  events.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  return {
    calendarName: prop(cal, "X-WR-CALNAME") ? unescapeText(prop(cal, "X-WR-CALNAME")!.value).trim() : null,
    calendarTimezone: calendarTz,
    events,
    warnings,
    stats: { vevents: vevents.length, instances, skipped },
  };
}

function isoDateInTz(instant: Date, tz: string): string {
  const w = instantToWall(instant, tz);
  return isoDate(w.y, w.mo, w.d);
}

function sortKey(e: ImportedCalendarEvent): string {
  return e.allDay ? `${e.startDate}T00:00:00.000Z` : e.start!;
}

function buildEvent(ev: ParsedVEvent, start: IcsTime, recurrenceKey: string | null, isInstance: boolean): ImportedCalendarEvent | null {
  const guess = guessEventType(ev.title, ev.description, ev.location);
  const base = {
    externalId: recurrenceKey ? `${ev.uid}::${recurrenceKey}` : ev.uid,
    uid: ev.uid,
    recurrenceId: recurrenceKey,
    title: ev.title,
    description: ev.description,
    location: ev.location,
    status: ev.status,
    eventType: guess.type as EventType,
    eventTypeConfidence: guess.confidence,
    isRecurringInstance: isInstance,
    version: ev.version,
    sourceUrl: ev.url,
  };
  if (start.kind === "date") {
    let endDate: string;
    if (ev.end?.kind === "date" && ev.start.kind === "date") {
      const spanDays = Math.max(1, Math.round((Date.parse(`${ev.end.date}T00:00:00Z`) - Date.parse(`${ev.start.date}T00:00:00Z`)) / DAY_MS));
      endDate = addDaysIso(start.date, spanDays);
    } else if (ev.duration) endDate = addDaysIso(start.date, Math.max(1, ev.duration.days));
    else endDate = addDaysIso(start.date, 1);
    return { ...base, allDay: true, start: null, end: null, startDate: start.date, endDate, timezone: null };
  }
  let endMs: number;
  if (ev.end?.kind === "datetime" && ev.start.kind === "datetime") {
    endMs = start.instant.getTime() + (ev.end.instant.getTime() - ev.start.instant.getTime());
  } else if (ev.duration) {
    const w = instantToWall(start.instant, start.tz);
    endMs = wallTimeToInstant(w.y, w.mo, w.d + ev.duration.days, w.h, w.mi, w.s, start.tz).getTime() + ev.duration.ms;
  } else endMs = start.instant.getTime();
  if (endMs < start.instant.getTime()) endMs = start.instant.getTime();
  return {
    ...base,
    allDay: false,
    start: start.instant.toISOString(),
    end: new Date(endMs).toISOString(),
    startDate: null,
    endDate: null,
    timezone: start.utc ? null : start.tz,
  };
}

// ── Export ────────────────────────────────────────────────────────────────

export interface SylloCalendarEventExport {
  id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  allDay: boolean;
  /** ISO instants for timed events. */
  start?: string;
  end?: string;
  /** 'YYYY-MM-DD' for all-day events (end exclusive). */
  startDate?: string;
  endDate?: string;
  eventType?: EventType;
  /** ISO instant; used for LAST-MODIFIED/DTSTAMP. */
  updatedAt?: string;
  /** Raw RRULE value (without "RRULE:"), passed through. */
  rrule?: string | null;
  status?: "confirmed" | "tentative" | "cancelled";
}

export interface IcsExportOptions {
  calendarName: string;
  timezone: string;
  /** DTSTAMP for all events (defaults to now). */
  now?: Date;
  /** Domain for UIDs (default "syllo.app"). */
  uidDomain?: string;
}

function utcStamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Folds a content line to max 75 octets (UTF-8 safe), RFC 5545 §3.1. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
      limit = 74; // continuation lines start with a space
    }
    cur += ch;
    curBytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function exportIcs(events: readonly SylloCalendarEventExport[], options: IcsExportOptions): string {
  const now = options.now ?? new Date();
  const domain = options.uidDomain ?? "syllo.app";
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Werloo//Werloo Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(options.calendarName)}`,
    `X-WR-TIMEZONE:${options.timezone}`,
  ];
  for (const e of events) {
    const v: string[] = ["BEGIN:VEVENT", `UID:${e.id.replace(/[^A-Za-z0-9._-]/g, "")}@${domain}`, `DTSTAMP:${utcStamp(now)}`];
    if (e.updatedAt) v.push(`LAST-MODIFIED:${utcStamp(new Date(e.updatedAt))}`);
    if (e.allDay) {
      if (!e.startDate) continue; // invalid event: skipped
      v.push(`DTSTART;VALUE=DATE:${e.startDate.replace(/-/g, "")}`);
      v.push(`DTEND;VALUE=DATE:${(e.endDate ?? addDaysIso(e.startDate, 1)).replace(/-/g, "")}`);
    } else {
      if (!e.start) continue;
      v.push(`DTSTART:${utcStamp(new Date(e.start))}`);
      v.push(`DTEND:${utcStamp(new Date(e.end ?? e.start))}`);
    }
    v.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.description) v.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) v.push(`LOCATION:${escapeText(e.location)}`);
    if (e.rrule) v.push(`RRULE:${e.rrule.replace(/^RRULE:/i, "").replace(/[\r\n]/g, "")}`);
    if (e.status) v.push(`STATUS:${e.status.toUpperCase()}`);
    if (e.eventType) v.push(`X-SYLLO-EVENT-TYPE:${e.eventType}`);
    v.push("END:VEVENT");
    lines.push(...v);
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
