-- handle_new_user bootstraps profile, preferences and notification preferences.
begin;

select tests.create_user(tests.alice(), 'alice@example.test',
  '{"full_name":"  Alise   Bērziņa  ","locale":"en","timezone":"Europe/Vilnius","birth_year":"2010"}');
select tests.create_user(tests.bob(), 'bob@example.test',
  '{"preferred_name":"Bobs","locale":"de","timezone":"Mars/Olympus","birth_year":"not-a-year"}');
select tests.create_user('c0000000-0000-4000-8000-000000000003', 'carol@example.test', null);

do $$
declare
  p public.profiles;
  n int;
begin
  select * into p from public.profiles where user_id = tests.alice();
  assert p.preferred_name = 'Alise Bērziņa', format('name normalised, got %L', p.preferred_name);
  assert p.locale = 'en', 'locale from metadata';
  assert p.timezone = 'Europe/Vilnius', 'valid timezone from metadata';
  assert p.birth_year = 2010, 'birth year parsed';
  assert p.country = 'LV' and p.is_demo = false and p.onboarding_step = 0, 'profile defaults';

  select * into p from public.profiles where user_id = tests.bob();
  assert p.preferred_name = 'Bobs', 'preferred_name wins';
  assert p.locale = 'lv', 'unsupported locale falls back to lv';
  assert p.timezone = 'Europe/Riga', 'invalid timezone falls back to Europe/Riga';
  assert p.birth_year is null, 'invalid birth year ignored';

  select * into p from public.profiles where user_id = 'c0000000-0000-4000-8000-000000000003';
  assert p.user_id is not null and p.preferred_name is null, 'null metadata is handled';

  assert exists (select 1 from public.user_preferences where user_id = tests.alice() and week_start = 1
                   and time_format = '24h' and auto_reschedule = false and retain_import_uploads = false),
    'user_preferences created with defaults';

  select count(*) into n from public.notification_preferences where user_id = tests.alice();
  assert n = 12, format('one notification preference per category, got %s', n);
  assert (select lead_minutes from public.notification_preferences
           where user_id = tests.alice() and category = 'homework_deadline') = 1440, 'deadline lead default';
end;
$$;

-- clients cannot make themselves demo accounts
select tests.authenticate_as(tests.alice());
update public.profiles set is_demo = true, preferred_name = 'Alise' where user_id = tests.alice();
select tests.reset_auth();
do $$
begin
  assert (select is_demo from public.profiles where user_id = tests.alice()) = false, 'is_demo is server-controlled';
  assert (select preferred_name from public.profiles where user_id = tests.alice()) = 'Alise', 'other columns editable';
  assert (select version from public.profiles where user_id = tests.alice()) = 2, 'version bumped on update';
end;
$$;

-- deleting the auth user cascades
delete from auth.users where id = 'c0000000-0000-4000-8000-000000000003';
do $$
begin
  assert not exists (select 1 from public.profiles where user_id = 'c0000000-0000-4000-8000-000000000003'), 'profile cascade';
  assert not exists (select 1 from public.notification_preferences where user_id = 'c0000000-0000-4000-8000-000000000003'), 'prefs cascade';
end;
$$;

rollback;
