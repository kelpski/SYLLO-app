"use client";

import { createSchoolLesson, deleteSchoolLesson, updateSchoolLesson, type SchoolLessonRow } from "@syllo/database";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button, Card, ErrorState, IconButton, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, SubjectDot, TimeInput, useToast } from "@syllo/ui";
import { weekdayName } from "@syllo/i18n";
import { errorKey, useInvalidate, useLessons, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useLocale, useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { minutesToTime, timeToMinutes } from "@/lib/time";

const LESSON_MINUTES = 40;
const BREAK_MINUTES = 10;
const FIRST_LESSON = "08:30";

/** Next default slot after the day's last lesson (Latvian bell schedule: 40 min + 10 min breaks). */
export function nextSlot(dayLessons: Pick<SchoolLessonRow, "end_time">[]): { start: string; end: string; number: number } {
  if (!dayLessons.length) return { start: FIRST_LESSON, end: minutesToTime(timeToMinutes(FIRST_LESSON) + LESSON_MINUTES), number: 1 };
  const lastEnd = Math.max(...dayLessons.map((l) => timeToMinutes(l.end_time)));
  const start = Math.min(lastEnd + BREAK_MINUTES, 23 * 60);
  return { start: minutesToTime(start), end: minutesToTime(Math.min(start + LESSON_MINUTES, 23 * 60 + 59)), number: dayLessons.length + 1 };
}

/** Weekly school timetable (school_lessons), saved as you edit. */
export function TimetableEditor({ weekdays = [1, 2, 3, 4, 5] }: { weekdays?: number[] }) {
  const t = useT();
  const locale = useLocale();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const lessons = useLessons();
  const subjects = useSubjects();
  const [showWeekend, setShowWeekend] = useState(false);
  const days = showWeekend ? [...weekdays, 6, 7] : weekdays;

  const op = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      toast({ title: t(errorKey(e)), variant: "error" });
    } finally {
      await invalidate("lessons", "calendar");
    }
  };

  if (lessons.isPending || subjects.isPending) return <Skeleton className="h-64" />;
  if (lessons.isError) return <ErrorState title={t("errors.server.title")} description={t(errorKey(lessons.error))} onRetry={() => lessons.refetch()} retryLabel={t("common.actions.retry")} />;
  if (!(subjects.data ?? []).length) return <p className="text-small text-foreground-secondary">{t("timetable.needSubjects")}</p>;

  const byDay = (d: number) => (lessons.data ?? []).filter((l) => l.weekday === d).sort((a, b) => a.start_time.localeCompare(b.start_time));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {days.map((d) => {
          const list = byDay(d);
          return (
            <Card key={d} padding="md" className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-body font-semibold capitalize">{weekdayName(d, locale)}</h4>
                <span className="text-caption text-foreground-muted">{t("common.count.lessons", { count: list.length })}</span>
              </div>
              <ul className="space-y-2">
                {list.map((l) => (
                  <LessonRow key={l.id} lesson={l} onChange={(patch) => void op(() => updateSchoolLesson(db, l.id, patch))} onDelete={() => void op(() => deleteSchoolLesson(db, l.id))} />
                ))}
              </ul>
              <Button
                size="sm"
                variant="ghost"
                leadingIcon={<Plus />}
                onClick={() => {
                  const slot = nextSlot(list);
                  const subject = subjects.data![0]!;
                  void op(() => createSchoolLesson(db, { weekday: d, start_time: slot.start, end_time: slot.end, lesson_number: slot.number, subject_id: subject.id, source: "manual" }));
                }}
              >
                {t("timetable.addLesson")}
              </Button>
            </Card>
          );
        })}
      </div>
      {!showWeekend ? (
        <Button size="sm" variant="link" onClick={() => setShowWeekend(true)}>
          {t("timetable.showWeekend")}
        </Button>
      ) : null}
    </div>
  );
}

function LessonRow({ lesson, onChange, onDelete }: { lesson: SchoolLessonRow; onChange: (patch: Partial<SchoolLessonRow>) => void; onDelete: () => void }) {
  const t = useT();
  const subjects = useSubjects();
  const [room, setRoom] = useState(lesson.room ?? "");
  return (
    <li className="grid grid-cols-[1fr_auto] gap-2 rounded-[12px] border border-border p-2 sm:grid-cols-[minmax(0,1.4fr)_5.5rem_5.5rem_4.5rem_auto] sm:items-center">
      <Select value={lesson.subject_id ?? ""} onValueChange={(v) => onChange({ subject_id: v })}>
        <SelectTrigger aria-label={t("tasks.fields.subject")} className="h-9">
          <SelectValue placeholder={t("tasks.fields.noSubject")} />
        </SelectTrigger>
        <SelectContent>
          {(subjects.data ?? []).map((s) => (
            <SelectItem key={s.id} value={s.id}>
              <span className="flex items-center gap-2">
                <SubjectDot color={hexToColorKey(s.color, s.name)} /> {s.name}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <IconButton size="sm" className="sm:order-last" label={t("common.actions.remove")} onClick={onDelete}>
        <X />
      </IconButton>
      <TimeInput
        aria-label={t("calendar.fields.start")}
        className="h-9"
        defaultValue={lesson.start_time.slice(0, 5)}
        onBlur={(e) => {
          const v = e.currentTarget.value;
          if (v && v !== lesson.start_time.slice(0, 5) && timeToMinutes(v) < timeToMinutes(lesson.end_time)) onChange({ start_time: v });
        }}
      />
      <TimeInput
        aria-label={t("calendar.fields.end")}
        className="h-9"
        defaultValue={lesson.end_time.slice(0, 5)}
        onBlur={(e) => {
          const v = e.currentTarget.value;
          if (v && v !== lesson.end_time.slice(0, 5) && timeToMinutes(v) > timeToMinutes(lesson.start_time)) onChange({ end_time: v });
        }}
      />
      <Input
        aria-label={t("calendar.fields.room")}
        placeholder={t("calendar.fields.room")}
        className="h-9"
        maxLength={40}
        value={room}
        onChange={(e) => setRoom(e.target.value)}
        onBlur={() => room !== (lesson.room ?? "") && onChange({ room: room.trim() || null })}
      />
    </li>
  );
}
