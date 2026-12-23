import type { SchoolLessonRow, StudySessionRow, TaskRow } from "@syllo/database";

export const TZ = "Europe/Riga";

export function task(p: Partial<TaskRow> & { id: string; title: string }): TaskRow {
  return {
    actual_minutes: null, ai_suggested_steps: null, ai_summary: null, archived_at: null, assessment_id: null, completed_at: null,
    created_at: "2026-12-01T10:00:00Z", custom_type_label: null, deleted_at: null, description: null, difficulty: null, due_date: null,
    due_time: null, estimated_minutes: 30, idempotency_key: null, importance: null, locked_fields: [], manual_priority: null, notes: null,
    original_instructions: null, priority_computed_at: null, priority_explanation: null, priority_level: null, priority_score: null,
    progress_percent: 0, recurrence: null, recurrence_parent_id: null, reminder_settings: {}, rrule: null, source: "manual",
    source_external_id: null, status: "todo", subject_id: null, tags: [], task_type: "homework", updated_at: "2026-12-01T10:00:00Z",
    user_id: "u", version: 1, ...p,
  };
}

export function lesson(p: Partial<SchoolLessonRow> & { id: string; weekday: number; start_time: string; end_time: string }): SchoolLessonRow {
  return {
    created_at: "", lesson_number: null, notes: null, room: "204", source: "manual", source_external_id: null, subject_id: "math",
    teacher_name: null, term_id: null, title: "Matemātika", updated_at: "", user_id: "u", valid_from: null, valid_until: null, version: 1,
    week_parity: "all", ...p,
  };
}

export function session(p: Partial<StudySessionRow> & { id: string; starts_at: string; ends_at: string }): StudySessionRow {
  return {
    task_id: null, status: "planned", is_flexible: true, is_locked: false, actual_minutes: null, assessment_id: null, completed_at: null,
    created_at: "", deleted_at: null, notes: null, plan_version_id: null, planned_minutes: 40, progress_delta: null, started_at: null,
    subject_id: null, title: null, updated_at: "", user_id: "u", version: 1, ...p,
  };
}
