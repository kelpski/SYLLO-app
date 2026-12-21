-- Demo seed: isolated, flagged, complete and relative to today.
do $$
declare
  demo constant uuid := 'de300000-0000-4000-8000-00000000de30';
  n int;
begin
  assert (select is_demo from public.profiles where user_id = demo), 'demo profile flagged';
  assert (select count(*) from public.profiles where is_demo) = 1, 'only the demo profile is flagged';
  assert (select preferred_name from public.profiles where user_id = demo) = 'Kristofers', 'demo name';
  assert (select timezone from public.profiles where user_id = demo) = 'Europe/Riga', 'demo timezone';
  assert (select grade_level from public.profiles where user_id = demo) = 10, 'grade 10';

  select count(*) into n from public.subjects where user_id = demo and deleted_at is null;
  assert n = 10, format('10 subjects, got %s', n);
  assert exists (select 1 from public.subjects where user_id = demo and name = 'Ķīmija'), 'Latvian subject names';

  select count(*) into n from public.school_lessons where user_id = demo;
  assert n >= 25, format('weekly timetable, got %s lessons', n);
  assert (select min(start_time) from public.school_lessons where user_id = demo) = time '08:30', 'school starts 08:30';
  assert not exists (select 1 from public.school_lessons where user_id = demo and end_time - start_time <> interval '40 minutes'),
    '40-minute lessons';

  assert exists (select 1 from public.tasks where user_id = demo and due_date < current_date and status = 'todo'), 'an overdue task';
  assert exists (select 1 from public.tasks where user_id = demo and due_date between current_date and current_date + 7), 'tasks this week';
  assert exists (select 1 from public.tasks where user_id = demo and status = 'completed' and completed_at is not null), 'a completed task';
  assert exists (select 1 from public.recurring_events where user_id = demo and rrule = 'FREQ=WEEKLY;BYDAY=TU,TH'
                   and start_time = '18:00' and event_type = 'sports_training'), 'boxing Tue/Thu 18:00';
  assert exists (select 1 from public.study_sessions where user_id = demo and status = 'planned' and starts_at > now()), 'planned sessions';
  assert not exists (select 1 from public.grades where user_id = demo and grading_system = 'lv_10' and value not between 1 and 10),
    'grades on 1–10 scale';
  assert (select count(*) from public.notification_preferences where user_id = demo) = 12, 'bootstrap rows exist';
  assert (select count(*) from public.flashcards where user_id = demo) >= 10, 'flashcards';
  assert exists (select 1 from public.document_chunks where user_id = demo and search_vector @@ to_tsquery('simple', 'krišana')),
    'Latvian full-text search on seed document';
end;
$$;
