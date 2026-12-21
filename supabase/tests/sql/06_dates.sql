-- Date-only deadlines never drift with the session timezone; instants do convert.
begin;

select tests.create_user(tests.alice(), 'alice@example.test');

set local time zone 'Pacific/Kiritimati';  -- UTC+14
insert into public.tasks (user_id, title, due_date, due_time)
  values (tests.alice(), 'Termiņš', '2027-03-28', '23:30');  -- 2027-03-28 is the EU DST switch
insert into public.calendar_events (user_id, title, starts_at, ends_at)
  values (tests.alice(), 'Instant', timestamptz '2027-03-28 08:30:00+03', timestamptz '2027-03-28 09:10:00+03');
insert into public.calendar_events (user_id, title, all_day, start_date, end_date)
  values (tests.alice(), 'Brīvdiena', true, '2027-05-04', '2027-05-04');

do $$
declare tz text;
begin
  foreach tz in array array['UTC', 'Pacific/Pago_Pago', 'America/Los_Angeles', 'Europe/Riga', 'Asia/Tokyo', 'Pacific/Kiritimati'] loop
    perform set_config('timezone', tz, true);
    assert (select due_date from public.tasks where title = 'Termiņš') = date '2027-03-28',
      format('due_date drifted under %s', tz);
    assert (select due_date::text from public.tasks where title = 'Termiņš') = '2027-03-28',
      format('due_date text drifted under %s', tz);
    assert (select due_time from public.tasks where title = 'Termiņš') = time '23:30', format('due_time drifted under %s', tz);
    assert (select start_date from public.calendar_events where title = 'Brīvdiena') = date '2027-05-04',
      format('all-day date drifted under %s', tz);
    -- the instant is the same moment everywhere
    assert (select starts_at from public.calendar_events where title = 'Instant') = timestamptz '2027-03-28 05:30:00+00',
      format('instant changed under %s', tz);
    -- rendering in the student's zone gives the original wall-clock time
    assert (select (starts_at at time zone 'Europe/Riga')::time from public.calendar_events where title = 'Instant') = time '08:30',
      format('Riga wall clock under %s', tz);
  end loop;
end;
$$;

-- timezone columns accept only valid IANA names
do $$
begin
  perform tests.assert_fails(format('update public.profiles set timezone = ''Europe/Atlantis'' where user_id = %L', tests.alice()),
    '23514', 'invalid IANA timezone rejected');
  update public.profiles set timezone = 'America/New_York' where user_id = tests.alice();
  perform tests.assert_fails(format(
    'insert into public.calendar_events (user_id, title, starts_at, ends_at) values (%L, ''bad'', now(), now() - interval ''1 minute'')', tests.alice()),
    '23514', 'event must end after it starts');
  perform tests.assert_fails(format(
    'insert into public.calendar_events (user_id, title, all_day, starts_at, ends_at) values (%L, ''bad'', true, now(), now() + interval ''1 hour'')', tests.alice()),
    '23514', 'all-day events use dates');
end;
$$;

rollback;
