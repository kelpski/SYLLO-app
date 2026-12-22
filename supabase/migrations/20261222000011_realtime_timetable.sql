-- Publish timetable and recurring-commitment tables to Realtime so edits made on one
-- device (e.g. the phone) appear live on others. Skipped on plain Postgres.
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'supabase_realtime publication not present: skipping';
    return;
  end if;

  foreach t in array array['recurring_events', 'school_lessons'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
