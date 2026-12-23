-- Columns the study environment needs so state is shared across devices instead of
-- being kept per device.

-- Grades the student excludes from averages (e.g. a test the teacher annulled).
alter table public.grades
  add column if not exists is_excluded boolean not null default false,
  add column if not exists exclusion_reason text
    check (exclusion_reason is null or char_length(exclusion_reason) <= 300);
comment on column public.grades.is_excluded is
  'Student-chosen exclusion from averages. Distinct from is_predicted (simulator) and formative weighting.';

-- Cached AI summary of a document (AI-generated; regenerated on demand).
alter table public.documents
  add column if not exists ai_summary jsonb,
  add column if not exists ai_summary_locale public.locale,
  add column if not exists ai_summary_generated_at timestamptz;
comment on column public.documents.ai_summary is
  'AI-generated summary with key concepts and page references. Never replaces the original document.';

-- A practice test can be prepared directly for an assignment, not only for an assessment.
alter table public.quizzes
  add column if not exists task_id uuid references public.tasks (id) on delete set null;
create index if not exists quizzes_task on public.quizzes (task_id);

drop trigger if exists quizzes_same_owner on public.quizzes;
create trigger quizzes_same_owner before insert or update on public.quizzes
  for each row execute function public.enforce_same_owner(
    'subject_id', 'subjects', 'assessment_id', 'assessments', 'document_id', 'documents',
    'task_id', 'tasks');
