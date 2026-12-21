-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0010 · Storage buckets + policies, Realtime publication
--
-- Both blocks are guarded so this migration also applies on plain PostgreSQL
-- (the local test cluster has no `storage` schema and no Realtime publication).
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Storage: private buckets, objects namespaced as "<auth.uid()>/…" ────────
do $$
declare
  b record;
  verb text;
  owner_check constant text :=
    'bucket_id in (''imports'', ''documents'', ''attachments'', ''avatars'') '
    || 'and split_part(name, ''/'', 1) = (select auth.uid())::text';
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present: skipping bucket and storage policy setup';
    return;
  end if;

  for b in
    select * from (values
      ('imports',     20971520::bigint, array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'application/pdf', 'text/plain', 'text/calendar']),
      ('documents',   52428800::bigint, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/markdown',
                                              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                                              'application/vnd.openxmlformats-officedocument.presentationml.presentation']),
      ('attachments', 26214400::bigint, null::text[]),
      ('avatars',     2097152::bigint,  array['image/png', 'image/jpeg', 'image/webp'])
    ) as t(id, size_limit, mime_types)
  loop
    execute 'insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
             values ($1, $1, false, $2, $3)
             on conflict (id) do update
               set public = false,
                   file_size_limit = excluded.file_size_limit,
                   allowed_mime_types = excluded.allowed_mime_types'
      using b.id, b.size_limit, b.mime_types;
  end loop;

  foreach verb in array array['select', 'insert', 'update', 'delete'] loop
    execute format('drop policy if exists %I on storage.objects', 'syllo_owner_' || verb);
    if verb in ('select', 'delete') then
      execute format('create policy %I on storage.objects for %s to authenticated using (%s)',
                     'syllo_owner_' || verb, verb, owner_check);
    elsif verb = 'insert' then
      execute format('create policy %I on storage.objects for insert to authenticated with check (%s)',
                     'syllo_owner_' || verb, owner_check);
    else
      execute format('create policy %I on storage.objects for update to authenticated using (%s) with check (%s)',
                     'syllo_owner_' || verb, owner_check, owner_check);
    end if;
  end loop;
end;
$$;

-- ── Realtime: cross-device sync for the core tables ─────────────────────────
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'supabase_realtime publication not present: skipping';
    return;
  end if;

  foreach t in array array['tasks', 'calendar_events', 'study_sessions', 'subjects', 'task_subtasks'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
