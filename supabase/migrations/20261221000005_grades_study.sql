-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0005 · Grades, goals, documents, flashcards, quizzes
-- ─────────────────────────────────────────────────────────────────────────────

-- ── grade_weights ───────────────────────────────────────────────────────────
create table public.grade_weights (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  term_id     uuid references public.academic_terms (id) on delete cascade,
  category    text not null check (char_length(category) between 1 and 60),
  weight      numeric(6, 3) not null check (weight > 0 and weight <= 100),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1,
  constraint grade_weights_unique unique nulls not distinct (user_id, subject_id, term_id, category)
);

comment on column public.grade_weights.category is 'Grade category, usually a task_type value (e.g. summative_assessment) or a teacher-defined label.';

create index grade_weights_subject on public.grade_weights (subject_id);
create index grade_weights_term on public.grade_weights (term_id);

create trigger grade_weights_touch before update on public.grade_weights
  for each row execute function public.touch_row();
create trigger grade_weights_same_owner before insert or update on public.grade_weights
  for each row execute function public.enforce_same_owner('subject_id', 'subjects', 'term_id', 'academic_terms');

-- ── grades ──────────────────────────────────────────────────────────────────
create table public.grades (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  subject_id          uuid not null references public.subjects (id) on delete cascade,
  assessment_id       uuid references public.assessments (id) on delete set null,
  term_id             uuid references public.academic_terms (id) on delete set null,
  grading_system      public.grading_system not null default 'lv_10',
  value               numeric(7, 2),
  max_value           numeric(7, 2),
  raw_value           text check (raw_value is null or char_length(raw_value) <= 20),
  category            text check (category is null or char_length(category) <= 60),
  weight              numeric(6, 3) check (weight is null or weight > 0),
  graded_on           date not null default current_date,
  title               text check (title is null or char_length(title) <= 200),
  comment             text,
  is_predicted        boolean not null default false,
  source              public.task_source not null default 'manual',
  source_external_id  text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             integer not null default 1,
  constraint grades_value_present check (value is not null or raw_value is not null),
  constraint grades_lv10_range check (grading_system <> 'lv_10' or value is null or value between 1 and 10),
  constraint grades_percentage_range check (grading_system <> 'percentage' or value is null or value between 0 and 100),
  constraint grades_max check (max_value is null or (max_value > 0 and (value is null or value <= max_value))),
  constraint grades_source_key unique (user_id, source, source_external_id)
);

comment on column public.grades.raw_value is 'Grade as shown by the school (e.g. "ieskaitīts", "nv", "A").';
comment on column public.grades.is_predicted is 'Hypothetical grade entered in the grade simulator; excluded from real averages.';

create index grades_user_subject on public.grades (user_id, subject_id, graded_on desc);
create index grades_subject on public.grades (subject_id);
create index grades_assessment on public.grades (assessment_id);
create index grades_term on public.grades (term_id);

create trigger grades_touch before update on public.grades
  for each row execute function public.touch_row();
create trigger grades_same_owner before insert or update on public.grades
  for each row execute function public.enforce_same_owner(
    'subject_id', 'subjects', 'assessment_id', 'assessments', 'term_id', 'academic_terms');

-- ── academic_goals ──────────────────────────────────────────────────────────
create table public.academic_goals (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  subject_id      uuid references public.subjects (id) on delete cascade,
  term_id         uuid references public.academic_terms (id) on delete set null,
  title           text not null check (char_length(title) between 1 and 200),
  target_value    numeric(7, 2),
  grading_system  public.grading_system not null default 'lv_10',
  target_date     date,
  status          public.goal_status not null default 'active',
  achieved_at     timestamptz,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         integer not null default 1
);

create index academic_goals_user on public.academic_goals (user_id, status);
create index academic_goals_subject on public.academic_goals (subject_id);
create index academic_goals_term on public.academic_goals (term_id);

create trigger academic_goals_touch before update on public.academic_goals
  for each row execute function public.touch_row();
create trigger academic_goals_same_owner before insert or update on public.academic_goals
  for each row execute function public.enforce_same_owner('subject_id', 'subjects', 'term_id', 'academic_terms');

-- ── documents + chunks (full-text search; optional embeddings) ──────────────
create table public.documents (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  folder_id          uuid references public.folders (id) on delete set null,
  subject_id         uuid references public.subjects (id) on delete set null,
  title              text not null check (char_length(title) between 1 and 300),
  description        text,
  kind               public.document_kind not null default 'pdf',
  storage_bucket     text not null default 'documents' check (storage_bucket in ('documents', 'imports', 'attachments')),
  storage_path       text,
  source_url         text check (source_url is null or source_url ~* '^https?://'),
  mime_type          text,
  size_bytes         bigint check (size_bytes >= 0),
  page_count         integer check (page_count >= 0),
  content_hash       text check (content_hash is null or content_hash ~ '^[0-9a-f]{64}$'),
  processing_status  public.processing_status not null default 'pending',
  processing_error   text,
  tags               text[] not null default '{}',
  search_vector      tsvector generated always as (
                       setweight(to_tsvector('simple', coalesce(title, '')), 'A')
                       || setweight(to_tsvector('simple', coalesce(description, '')), 'B')
                     ) stored,
  deleted_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            integer not null default 1,
  constraint documents_path_owner check (storage_path is null or storage_path like user_id::text || '/%')
);

comment on column public.documents.search_vector is 'Uses the ''simple'' text-search config (no stemming) so Latvian and English both match on exact words.';

create index documents_user on public.documents (user_id, created_at desc) where deleted_at is null;
create index documents_folder on public.documents (folder_id);
create index documents_subject on public.documents (subject_id);
create index documents_search on public.documents using gin (search_vector);
create index documents_user_hash on public.documents (user_id, content_hash);
create index documents_deleted on public.documents (deleted_at) where deleted_at is not null;

create trigger documents_touch before update on public.documents
  for each row execute function public.touch_row();
create trigger documents_same_owner before insert or update on public.documents
  for each row execute function public.enforce_same_owner('folder_id', 'folders', 'subject_id', 'subjects');

create table public.document_chunks (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  document_id    uuid not null references public.documents (id) on delete cascade,
  chunk_index    integer not null check (chunk_index >= 0),
  page_number    integer check (page_number >= 1),
  content        text not null,
  token_count    integer check (token_count >= 0),
  search_vector  tsvector generated always as (to_tsvector('simple', content)) stored,
  created_at     timestamptz not null default now(),
  constraint document_chunks_position unique (document_id, chunk_index)
);

create index document_chunks_user on public.document_chunks (user_id);
create index document_chunks_search on public.document_chunks using gin (search_vector);

create trigger document_chunks_same_owner before insert or update on public.document_chunks
  for each row execute function public.enforce_same_owner('document_id', 'documents');

-- Optional semantic search: only when pgvector is installable (always on Supabase).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'vector') then
    create extension if not exists vector with schema extensions;
    alter table public.document_chunks add column if not exists embedding extensions.vector(1536);
    create index if not exists document_chunks_embedding
      on public.document_chunks using hnsw (embedding extensions.vector_cosine_ops);
    comment on column public.document_chunks.embedding is 'OpenAI text-embedding-3-small (1536 dims). Null until embedded.';
  else
    raise notice 'pgvector not available: document_chunks.embedding skipped (full-text search still works).';
  end if;
end;
$$;

-- ── flashcards ──────────────────────────────────────────────────────────────
create table public.flashcard_decks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  subject_id   uuid references public.subjects (id) on delete set null,
  document_id  uuid references public.documents (id) on delete set null,
  title        text not null check (char_length(title) between 1 and 200),
  description  text,
  color        text check (color is null or public.is_hex_color(color)),
  origin       public.content_origin not null default 'manual',
  deleted_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 1
);

create index flashcard_decks_user on public.flashcard_decks (user_id) where deleted_at is null;
create index flashcard_decks_subject on public.flashcard_decks (subject_id);
create index flashcard_decks_document on public.flashcard_decks (document_id);
create index flashcard_decks_deleted on public.flashcard_decks (deleted_at) where deleted_at is not null;

create trigger flashcard_decks_touch before update on public.flashcard_decks
  for each row execute function public.touch_row();
create trigger flashcard_decks_same_owner before insert or update on public.flashcard_decks
  for each row execute function public.enforce_same_owner('subject_id', 'subjects', 'document_id', 'documents');

create table public.flashcards (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  deck_id           uuid not null references public.flashcard_decks (id) on delete cascade,
  source_chunk_id   uuid references public.document_chunks (id) on delete set null,
  front             text not null check (char_length(front) between 1 and 2000),
  back              text not null check (char_length(back) between 1 and 4000),
  hint              text,
  tags              text[] not null default '{}',
  ease_factor       numeric(4, 2) not null default 2.50 check (ease_factor >= 1.30),
  interval_days     integer not null default 0 check (interval_days >= 0),
  repetitions       integer not null default 0 check (repetitions >= 0),
  lapses            integer not null default 0 check (lapses >= 0),
  due_at            timestamptz not null default now(),
  last_reviewed_at  timestamptz,
  is_suspended      boolean not null default false,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           integer not null default 1
);

comment on table public.flashcards is 'Cards with SM-2 scheduling state (ease_factor, interval_days, repetitions, due_at).';

create index flashcards_deck on public.flashcards (deck_id, sort_order);
create index flashcards_user_due on public.flashcards (user_id, due_at) where not is_suspended;
create index flashcards_source_chunk on public.flashcards (source_chunk_id);

create trigger flashcards_touch before update on public.flashcards
  for each row execute function public.touch_row();
create trigger flashcards_same_owner before insert or update on public.flashcards
  for each row execute function public.enforce_same_owner('deck_id', 'flashcard_decks', 'source_chunk_id', 'document_chunks');

create table public.flashcard_reviews (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users (id) on delete cascade,
  flashcard_id           uuid not null references public.flashcards (id) on delete cascade,
  rating                 smallint not null check (rating between 0 and 5),
  reviewed_at            timestamptz not null default now(),
  duration_ms            integer check (duration_ms >= 0),
  previous_interval_days integer,
  new_interval_days      integer,
  previous_ease_factor   numeric(4, 2),
  new_ease_factor        numeric(4, 2),
  created_at             timestamptz not null default now()
);

comment on column public.flashcard_reviews.rating is 'SM-2 recall quality 0 (blackout) – 5 (perfect).';

create index flashcard_reviews_card on public.flashcard_reviews (flashcard_id, reviewed_at desc);
create index flashcard_reviews_user on public.flashcard_reviews (user_id, reviewed_at desc);

create trigger flashcard_reviews_same_owner before insert or update on public.flashcard_reviews
  for each row execute function public.enforce_same_owner('flashcard_id', 'flashcards');

-- ── quizzes ─────────────────────────────────────────────────────────────────
create table public.quizzes (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  subject_id     uuid references public.subjects (id) on delete set null,
  assessment_id  uuid references public.assessments (id) on delete set null,
  document_id    uuid references public.documents (id) on delete set null,
  title          text not null check (char_length(title) between 1 and 200),
  description    text,
  origin         public.content_origin not null default 'manual',
  time_limit_seconds integer check (time_limit_seconds > 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        integer not null default 1
);

create index quizzes_user on public.quizzes (user_id, created_at desc);
create index quizzes_subject on public.quizzes (subject_id);
create index quizzes_assessment on public.quizzes (assessment_id);
create index quizzes_document on public.quizzes (document_id);

create trigger quizzes_touch before update on public.quizzes
  for each row execute function public.touch_row();
create trigger quizzes_same_owner before insert or update on public.quizzes
  for each row execute function public.enforce_same_owner(
    'subject_id', 'subjects', 'assessment_id', 'assessments', 'document_id', 'documents');

create table public.quiz_questions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  quiz_id         uuid not null references public.quizzes (id) on delete cascade,
  position        integer not null default 0,
  question_type   public.quiz_question_type not null default 'single_choice',
  prompt          text not null check (char_length(prompt) between 1 and 4000),
  options         jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  correct_answer  jsonb,
  explanation     text,
  points          numeric(6, 2) not null default 1 check (points >= 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         integer not null default 1
);

create index quiz_questions_quiz on public.quiz_questions (quiz_id, position);
create index quiz_questions_user on public.quiz_questions (user_id);

create trigger quiz_questions_touch before update on public.quiz_questions
  for each row execute function public.touch_row();
create trigger quiz_questions_same_owner before insert or update on public.quiz_questions
  for each row execute function public.enforce_same_owner('quiz_id', 'quizzes');

create table public.quiz_attempts (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  quiz_id           uuid not null references public.quizzes (id) on delete cascade,
  started_at        timestamptz not null default now(),
  completed_at      timestamptz,
  score             numeric(8, 2),
  max_score         numeric(8, 2),
  duration_seconds  integer check (duration_seconds >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           integer not null default 1
);

create index quiz_attempts_quiz on public.quiz_attempts (quiz_id, started_at desc);
create index quiz_attempts_user on public.quiz_attempts (user_id, started_at desc);

create trigger quiz_attempts_touch before update on public.quiz_attempts
  for each row execute function public.touch_row();
create trigger quiz_attempts_same_owner before insert or update on public.quiz_attempts
  for each row execute function public.enforce_same_owner('quiz_id', 'quizzes');

create table public.quiz_answers (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  attempt_id      uuid not null references public.quiz_attempts (id) on delete cascade,
  question_id     uuid not null references public.quiz_questions (id) on delete cascade,
  answer          jsonb,
  is_correct      boolean,
  points_awarded  numeric(6, 2) check (points_awarded >= 0),
  answered_at     timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  constraint quiz_answers_unique unique (attempt_id, question_id)
);

create index quiz_answers_user on public.quiz_answers (user_id);
create index quiz_answers_question on public.quiz_answers (question_id);

create trigger quiz_answers_same_owner before insert or update on public.quiz_answers
  for each row execute function public.enforce_same_owner('attempt_id', 'quiz_attempts', 'question_id', 'quiz_questions');
