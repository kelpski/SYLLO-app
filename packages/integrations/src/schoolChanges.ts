import type { ScheduleChange, SchoolLesson } from "./types";

const slotKey = (l: SchoolLesson) => `${l.date}#${l.lessonNumber ?? l.startTime ?? "?"}`;

/**
 * Compares two timetable snapshots (by externalId, falling back to date+slot) and reports
 * cancellations, moves, room/teacher changes and added lessons. Pure; shared by all providers.
 */
export function detectScheduleChanges(previous: readonly SchoolLesson[], current: readonly SchoolLesson[]): ScheduleChange[] {
  const changes: ScheduleChange[] = [];
  const prevById = new Map(previous.map((l) => [l.externalId, l]));
  const prevBySlot = new Map(previous.map((l) => [`${slotKey(l)}#${l.subject}`, l]));
  const matched = new Set<string>();

  for (const cur of current) {
    const prev = prevById.get(cur.externalId) ?? prevBySlot.get(`${slotKey(cur)}#${cur.subject}`) ?? null;
    if (!prev) {
      if (!cur.cancelled) changes.push({ kind: "lesson_added", lesson: cur, previous: null });
      continue;
    }
    matched.add(prev.externalId);
    if (cur.cancelled && !prev.cancelled) {
      changes.push({ kind: "lesson_cancelled", lesson: cur, previous: prev });
      continue;
    }
    if (cur.date !== prev.date || cur.startTime !== prev.startTime || cur.lessonNumber !== prev.lessonNumber) {
      changes.push({ kind: "lesson_moved", lesson: cur, previous: prev });
    }
    if ((cur.room ?? null) !== (prev.room ?? null)) changes.push({ kind: "room_changed", lesson: cur, previous: prev });
    if ((cur.teacher ?? null) !== (prev.teacher ?? null)) changes.push({ kind: "teacher_changed", lesson: cur, previous: prev });
  }
  for (const prev of previous) {
    if (!matched.has(prev.externalId) && !prev.cancelled) {
      changes.push({ kind: "lesson_cancelled", lesson: { ...prev, cancelled: true }, previous: prev });
    }
  }
  return changes;
}
