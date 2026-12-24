-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0017 · Direct-to-storage uploads: expiry of unclaimed staged files
--
-- POST /api/v1/uploads issues signed upload tokens for `<uid>/<purpose>/<uuid>.<ext>`. Supabase
-- keeps signed upload URLs valid for 2 hours (not configurable), so the server compensates:
-- staged `import` files (imports bucket) and `chat_image` files (attachments bucket) that were
-- never claimed are listed here after 24 hours and deleted by the daily purge cron through the
-- Storage API. `document` and `attachment` uploads are referenced by rows and are not staged.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.list_stale_staged_uploads(
  p_older_than interval default interval '24 hours',
  p_limit integer default 1000
)
returns table (bucket text, path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Plain PostgreSQL (tests) has no storage schema: nothing to list.
  if to_regclass('storage.objects') is null then
    return;
  end if;
  return query execute
    'select o.bucket_id::text, o.name::text
       from storage.objects o
      where ((o.bucket_id = ''imports'' and o.name ~ ''^[0-9a-f-]{36}/import/[0-9a-f-]{36}\.[a-z]{2,4}$'')
          or (o.bucket_id = ''attachments'' and o.name ~ ''^[0-9a-f-]{36}/chat_image/[0-9a-f-]{36}\.[a-z]{2,4}$''))
        and o.created_at < now() - $1
      order by o.created_at
      limit greatest(1, least($2, 10000))'
    using p_older_than, p_limit;
end;
$$;

comment on function public.list_stale_staged_uploads(interval, integer) is
  'Unclaimed direct uploads (imports/<uid>/import/…, attachments/<uid>/chat_image/…) older than p_older_than; the purge cron deletes them via the Storage API. Service role only.';

revoke execute on function public.list_stale_staged_uploads(interval, integer) from public, anon, authenticated;
grant execute on function public.list_stale_staged_uploads(interval, integer) to service_role;
