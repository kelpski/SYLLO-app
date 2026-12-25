-- ─────────────────────────────────────────────────────────────────────────────
-- Werloo · DEVELOPMENT DEMO SEED — fictional data only. NEVER run in production.
--
-- Creates the demo student "Kristofers" (demo@syllo.dev, password
-- `syllo-demo-2026`, Europe/Riga, 10th grade) with subjects, a weekly
-- timetable, homework and assessments dated relative to CURRENT_DATE, personal
-- commitments, availability, study sessions, grades (1–10), flashcards and a
-- backpack checklist. Everything is tagged profiles.is_demo = true.
--
-- Safeguards:
--   * Refuses to run on a production database. Mark one with
--       insert into app_private.instance_settings (key, value) values ('environment', 'production');
--     (hosted Supabase does not allow `alter database … set app.environment`; on self-hosted
--     Postgres that setting is also honoured).
--   * Touches only the fixed demo user id below (re-running deletes and
--     recreates that one account, so the seed is idempotent and dates stay fresh).
--   * `supabase db push` never runs seeds; `supabase db reset` (local) does.
-- ─────────────────────────────────────────────────────────────────────────────

do $$
begin
  if coalesce(current_setting('app.environment', true), '') = 'production'
     or (to_regclass('app_private.instance_settings') is not null
         and exists (select 1 from app_private.instance_settings
                     where key = 'environment' and value = 'production')) then
    raise exception 'Refusing to load Werloo demo data: this database is marked as production';
  end if;
end;
$$;

-- Helper: date of the next ISO weekday (1 = Monday) on/after today, plus N weeks.
create or replace function pg_temp.next_dow(p_isodow int, p_weeks int default 0)
returns date
language sql
stable
as $$
  select current_date
         + ((p_isodow - extract(isodow from current_date)::int + 7) % 7)
         + 7 * p_weeks
$$;

-- Helper: local Riga wall-clock time on a date → timestamptz instant.
create or replace function pg_temp.riga(p_date date, p_time time)
returns timestamptz
language sql
stable
as $$
  select (p_date + p_time) at time zone 'Europe/Riga'
$$;

do $$
declare
  demo constant uuid := 'de300000-0000-4000-8000-00000000de30';
  demo_email constant text := 'demo@syllo.dev';
  school_year int := case when extract(month from current_date) >= 8
                          then extract(year from current_date)::int
                          else extract(year from current_date)::int - 1 end;
  term uuid;
  s_mat uuid; s_lv uuid; s_en uuid; s_bio uuid; s_fiz uuid;
  s_kim uuid; s_lit uuid; s_eko uuid; s_vest uuid; s_dat uuid;
  a_mat uuid; a_bio uuid; a_kim uuid;
  t_mat_hw uuid; t_mat_pd uuid; t_lit uuid; t_dat uuid; t_eko uuid; t_bio uuid; t_lv uuid;
  plan uuid; plan_v uuid;
  deck_en uuid; deck_bio uuid;
  doc_fiz uuid;
  boxing uuid;
begin
  -- Wipe any previous demo account (cascades to all demo rows).
  delete from auth.users where id = demo or email = demo_email;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', demo, 'authenticated', 'authenticated', demo_email,
    extensions.crypt('syllo-demo-2026', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"preferred_name":"Kristofers","locale":"lv","timezone":"Europe/Riga"}'::jsonb,
    now(), now(), '', '', '', ''
  );

  if to_regclass('auth.identities') is not null then
    execute $sql$
      insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values ($1::text, $1, jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true), 'email', now(), now(), now())
    $sql$ using demo, demo_email;
  end if;

  -- profile + preferences (rows created by handle_new_user)
  update public.profiles
     set grade_level = 10,
         school_name = 'Werloo Demo vidusskola',
         country = 'LV',
         onboarding_step = 8,
         onboarding_completed_at = now(),
         is_demo = true
   where user_id = demo;

  update public.user_preferences
     set preferred_study_periods = '{afternoon,evening}',
         session_length_minutes = 40,
         break_length_minutes = 10,
         max_daily_study_minutes = 150,
         free_days = '{}',
         latest_finish_time = '21:30',
         test_prep_lead_days = 5,
         task_order_preference = 'hard_first',
         buffer_minutes = 15,
         weekend_available = true,
         weekend_max_study_minutes = 120
   where user_id = demo;

  insert into public.consent_records (user_id, consent_type, granted, policy_version, source) values
    (demo, 'terms_of_service', true, '2026-09', 'onboarding'),
    (demo, 'privacy_policy', true, '2026-09', 'onboarding'),
    (demo, 'ai_processing', true, '2026-09', 'onboarding');

  -- academic year
  insert into public.academic_terms (user_id, name, starts_on, ends_on, is_current)
  values (demo, format('%s./%s. mācību gads', school_year, school_year + 1),
          make_date(school_year, 9, 1), make_date(school_year + 1, 6, 15), true)
  returning id into term;

  -- subjects
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Matemātika', 'MAT', '#4F6BFF', 'sigma', 'Ilze Kalniņa', '204', 4, 1) returning id into s_mat;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Latviešu valoda', 'LV', '#E5484D', 'languages', 'Dace Ozoliņa', '112', 3, 2) returning id into s_lv;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Angļu valoda', 'EN', '#0EA5E9', 'globe', 'Laura Bērziņa', '305', 2, 3) returning id into s_en;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Bioloģija', 'BIO', '#22A06B', 'leaf', 'Andris Liepiņš', '218', 3, 4) returning id into s_bio;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Fizika', 'FIZ', '#8B5CF6', 'atom', 'Edgars Vītols', '221', 5, 5) returning id into s_fiz;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Ķīmija', 'ĶĪM', '#F59E0B', 'flask-conical', 'Inese Krūmiņa', '219', 4, 6) returning id into s_kim;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Literatūra', 'LIT', '#D946EF', 'book-open', 'Dace Ozoliņa', '112', 2, 7) returning id into s_lit;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Ekonomika', 'EKO', '#14B8A6', 'trending-up', 'Mārtiņš Zariņš', '310', 3, 8) returning id into s_eko;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Vēsture', 'VĒS', '#B45309', 'landmark', 'Rita Siliņa', '108', 3, 9) returning id into s_vest;
  insert into public.subjects (user_id, term_id, name, short_name, color, icon, teacher_name, room, difficulty, sort_order)
  values (demo, term, 'Datorika', 'DAT', '#64748B', 'code', 'Jānis Celmiņš', '401', 2, 10) returning id into s_dat;

  update public.user_preferences set hardest_subject_ids = array[s_fiz, s_mat] where user_id = demo;

  -- weekly timetable: 40-minute lessons from 08:30, 10-minute breaks, 30-minute lunch after lesson 4
  insert into public.school_lessons (user_id, subject_id, term_id, weekday, lesson_number, start_time, end_time, room)
  select demo, l.subject_id, term, l.weekday, l.lesson_number, p.start_time, p.end_time, s.room
  from (values
      -- Monday
      (1, 1, s_mat), (1, 2, s_mat), (1, 3, s_lv), (1, 4, s_en), (1, 5, s_bio), (1, 6, s_vest),
      -- Tuesday
      (2, 1, s_fiz), (2, 2, s_fiz), (2, 3, s_lit), (2, 4, s_mat), (2, 5, s_eko), (2, 6, s_dat), (2, 7, s_dat),
      -- Wednesday
      (3, 1, s_kim), (3, 2, s_kim), (3, 3, s_en), (3, 4, s_lv), (3, 5, s_vest), (3, 6, s_bio),
      -- Thursday
      (4, 1, s_mat), (4, 2, s_lv), (4, 3, s_lit), (4, 4, s_fiz), (4, 5, s_en), (4, 6, s_eko),
      -- Friday
      (5, 1, s_bio), (5, 2, s_kim), (5, 3, s_mat), (5, 4, s_lv), (5, 5, s_vest)
    ) as l(weekday, lesson_number, subject_id)
  join (values
      (1, time '08:30', time '09:10'),
      (2, time '09:20', time '10:00'),
      (3, time '10:10', time '10:50'),
      (4, time '11:00', time '11:40'),
      (5, time '12:10', time '12:50'),
      (6, time '13:00', time '13:40'),
      (7, time '13:50', time '14:30'),
      (8, time '14:40', time '15:20')
    ) as p(lesson_number, start_time, end_time) using (lesson_number)
  join public.subjects s on s.id = l.subject_id;

  -- assessments
  insert into public.assessments (user_id, subject_id, term_id, title, assessment_type, topics, scheduled_on, weight, max_score)
  values (demo, s_mat, term, 'Pārbaudes darbs: kvadrātfunkcija', 'summative_assessment',
          '{"kvadrātfunkcijas grafiks","virsotnes koordinātas","kvadrātnevienādības"}', pg_temp.next_dow(4, 1), 1.0, 30)
  returning id into a_mat;
  insert into public.assessments (user_id, subject_id, term_id, title, assessment_type, topics, scheduled_on, weight)
  values (demo, s_bio, term, 'Ieskaite: šūnas uzbūve un funkcijas', 'test',
          '{"šūnas organoīdi","augu un dzīvnieku šūna","šūnas membrāna"}', pg_temp.next_dow(5, 1), 1.0)
  returning id into a_bio;
  insert into public.assessments (user_id, subject_id, term_id, title, assessment_type, topics, scheduled_on, weight)
  values (demo, s_kim, term, 'Formatīvais tests: ķīmiskās saites', 'formative_assessment',
          '{"jonu saite","kovalentā saite","metāliskā saite"}', pg_temp.next_dow(3, 0), 0.5)
  returning id into a_kim;

  -- tasks
  insert into public.tasks (user_id, subject_id, title, original_instructions, task_type, due_date, estimated_minutes, difficulty, importance, source)
  values (demo, s_mat, 'Kvadrātvienādojumi: 112.–118. uzdevums',
          'Atrisināt mācību grāmatas 47. lpp. 112.–118. uzdevumu. Pierakstīt pilnu risinājuma gaitu, atbildes pārbaudīt ar Vjeta teorēmu.',
          'homework', pg_temp.next_dow(2, 0), 45, 3, 3, 'manual')
  returning id into t_mat_hw;

  insert into public.tasks (user_id, subject_id, assessment_id, title, description, task_type, due_date, due_time, estimated_minutes, difficulty, importance)
  values (demo, s_mat, a_mat, 'Pārbaudes darbs: kvadrātfunkcija',
          'Atkārtot grafika zīmēšanu, virsotnes formulu un kvadrātnevienādību risināšanu ar intervālu metodi.',
          'summative_assessment', pg_temp.next_dow(4, 1), '08:30', 180, 4, 5)
  returning id into t_mat_pd;

  insert into public.tasks (user_id, subject_id, title, original_instructions, task_type, due_date, estimated_minutes, difficulty, importance)
  values (demo, s_lv, 'Eseja “Mana pilsēta pēc 20 gadiem”',
          'Uzrakstīt argumentētu eseju (350–450 vārdi). Iekļaut vismaz divus argumentus un vienu pretargumentu. Iesniegt e-klasē kā .docx.',
          'assignment', pg_temp.next_dow(4, 0) + 7, 90, 3, 4)
  returning id into t_lv;

  insert into public.tasks (user_id, subject_id, title, task_type, due_date, estimated_minutes, difficulty, importance, tags)
  values (demo, s_en, 'Vocabulary Unit 5: 30 words', 'homework', pg_temp.next_dow(3, 0), 25, 2, 3, '{vārdi}');

  insert into public.tasks (user_id, subject_id, assessment_id, title, task_type, due_date, estimated_minutes, difficulty, importance)
  values (demo, s_bio, a_bio, 'Ieskaite: šūnas uzbūve un funkcijas', 'test', pg_temp.next_dow(5, 1), 150, 3, 5)
  returning id into t_bio;

  insert into public.tasks (user_id, subject_id, title, original_instructions, task_type, due_date, estimated_minutes, difficulty, importance)
  values (demo, s_fiz, 'Laboratorijas darbs: brīvās krišanas paātrinājums — atskaite',
          'Noformēt laboratorijas darba atskaiti pēc parauga: mērījumu tabula, aprēķini, kļūdu novērtējums un secinājumi.',
          'practical_work', pg_temp.next_dow(2, 1), 70, 4, 4);

  insert into public.tasks (user_id, subject_id, assessment_id, title, task_type, due_date, estimated_minutes, difficulty, importance)
  values (demo, s_kim, a_kim, 'Formatīvais tests: ķīmiskās saites', 'formative_assessment', pg_temp.next_dow(3, 0), 60, 3, 3);

  insert into public.tasks (user_id, subject_id, title, original_instructions, task_type, status, due_date, estimated_minutes, actual_minutes, difficulty, importance, progress_percent)
  values (demo, s_lit, 'Mājas lasīšana: R. Blaumanis “Purva bridējs”',
          'Izlasīt R. Blaumaņa noveli “Purva bridējs”. Sagatavoties sarunai par Kaspara un Annas tēliem un novelei raksturīgajām iezīmēm.',
          'reading', 'in_progress', current_date + 13, 240, 80, 2, 3, 35)
  returning id into t_lit;

  insert into public.tasks (user_id, subject_id, title, description, task_type, due_date, estimated_minutes, difficulty, importance)
  values (demo, s_eko, 'Prezentācija: inflācija Latvijā', 'Pāru darbs ar Emīliju. 8–10 slaidi, 5 minūšu uzstāšanās.',
          'presentation', pg_temp.next_dow(2, 1) + 7, 120, 3, 4)
  returning id into t_eko;

  insert into public.tasks (user_id, subject_id, title, original_instructions, task_type, due_date, estimated_minutes, difficulty, importance)
  values (demo, s_vest, 'Konspekts: neatkarības atjaunošana (1987–1991)',
          'Izveidot konspektu par Trešās atmodas notikumiem: Baltijas ceļš, barikādes, 1990. gada 4. maija deklarācija.',
          'homework', current_date - 1, 40, 2, 3);

  insert into public.tasks (user_id, subject_id, title, description, task_type, due_date, estimated_minutes, difficulty, importance, tags)
  values (demo, s_dat, 'Projekts: Python spēle “Karātavas”', 'Spēle ar vārdu sarakstu no faila, ievades pārbaudi un rezultātu tabulu.',
          'research_project', current_date + 18, 300, 3, 4, '{python,projekts}')
  returning id into t_dat;

  insert into public.tasks (user_id, subject_id, title, task_type, status, due_date, estimated_minutes, actual_minutes, difficulty, importance)
  values (demo, s_en, 'Reading comprehension, p. 54', 'homework', 'completed', current_date - 1, 30, 25, 2, 2);

  insert into public.tasks (user_id, title, task_type, due_date, estimated_minutes, importance)
  values (demo, 'Sagatavot sporta somu boksa turnīram', 'personal', pg_temp.next_dow(6, 0), 15, 2);

  -- subtasks
  insert into public.task_subtasks (user_id, task_id, title, is_completed, sort_order, estimated_minutes) values
    (demo, t_mat_pd, 'Atkārtot kvadrātfunkcijas grafika īpašības', true, 1, 30),
    (demo, t_mat_pd, 'Atrisināt paraugdarbu no e-klases', false, 2, 60),
    (demo, t_mat_pd, 'Kvadrātnevienādības ar intervālu metodi', false, 3, 45),
    (demo, t_mat_pd, 'Pārbaudīt kļūdas un pajautāt skolotājai', false, 4, 15),
    (demo, t_dat, 'Vārdu saraksta nolasīšana no faila', true, 1, 45),
    (demo, t_dat, 'Spēles cikls un ievades pārbaude', false, 2, 120),
    (demo, t_dat, 'Rezultātu tabula', false, 3, 60),
    (demo, t_dat, 'Testēšana un README', false, 4, 45),
    (demo, t_eko, 'Atrast CSP datus par inflāciju', false, 1, 30),
    (demo, t_eko, 'Sadalīt slaidus ar Emīliju', true, 2, 10),
    (demo, t_lv, 'Plāns un argumenti', false, 1, 20),
    (demo, t_lv, 'Melnraksts', false, 2, 50),
    (demo, t_lv, 'Pareizrakstības pārbaude', false, 3, 20);

  insert into public.task_dependencies (user_id, task_id, depends_on_task_id) values (demo, t_mat_pd, t_mat_hw);

  -- personal commitments
  insert into public.recurring_events (user_id, event_type, title, location, rrule, starts_on, start_time, duration_minutes, is_fixed, is_protected, color)
  values (demo, 'sports_training', 'Bokss — treniņš', 'Sporta klubs “Cīņa”, Rīga',
          'FREQ=WEEKLY;BYDAY=TU,TH', make_date(school_year, 9, 1), '18:00', 90, true, false, '#EF4444')
  returning id into boxing;
  insert into public.recurring_events (user_id, event_type, title, location, rrule, starts_on, start_time, duration_minutes, is_fixed, color)
  values (demo, 'personal_appointment', 'Ģitāras nodarbība', 'Mūzikas studija', 'FREQ=WEEKLY;BYDAY=WE',
          make_date(school_year, 9, 1), '16:30', 60, true, '#F97316');
  insert into public.recurring_events (user_id, event_type, title, rrule, starts_on, start_time, duration_minutes, is_fixed, is_protected, color)
  values (demo, 'personal_appointment', 'Ģimenes vakariņas', 'FREQ=WEEKLY;BYDAY=SU',
          make_date(school_year, 9, 1), '18:30', 90, true, true, '#A855F7');
  insert into public.recurring_events (user_id, event_type, title, rrule, starts_on, start_time, duration_minutes, is_fixed, color)
  values (demo, 'sports_training', 'Rīta skrējiens', 'FREQ=WEEKLY;BYDAY=SA',
          make_date(school_year, 9, 1), '09:00', 45, false, '#EF4444');

  insert into public.calendar_events (user_id, event_type, title, location, starts_at, ends_at, is_fixed)
  values (demo, 'personal_appointment', 'Zobārsts', 'Zobārstniecības klīnika, Brīvības iela',
          pg_temp.riga(pg_temp.next_dow(1, 1), '15:30'), pg_temp.riga(pg_temp.next_dow(1, 1), '16:15'), true);
  insert into public.calendar_events (user_id, event_type, title, location, starts_at, ends_at, is_fixed)
  values (demo, 'sports_training', 'Boksa turnīrs (junioru grupa)', 'Sporta komplekss “Daugava”',
          pg_temp.riga(pg_temp.next_dow(6, 0), '11:00'), pg_temp.riga(pg_temp.next_dow(6, 0), '15:00'), true);
  insert into public.calendar_events (user_id, event_type, title, starts_at, ends_at, is_fixed, task_id, subject_id)
  values (demo, 'deadline', 'Eseja jāiesniedz e-klasē', pg_temp.riga(pg_temp.next_dow(4, 0) + 7, '20:00'),
          pg_temp.riga(pg_temp.next_dow(4, 0) + 7, '20:15'), true, t_lv, s_lv);
  insert into public.calendar_events (user_id, event_type, title, all_day, start_date, end_date, is_fixed)
  values (demo, 'custom', 'Skolas projektu nedēļa', true, pg_temp.next_dow(1, 2), pg_temp.next_dow(1, 2) + 4, true);
  -- one cancelled occurrence of boxing (coach away)
  insert into public.calendar_events (user_id, recurring_event_id, recurrence_id, event_type, title, starts_at, ends_at, is_cancelled)
  values (demo, boxing, pg_temp.riga(pg_temp.next_dow(4, 1), '18:00'), 'sports_training', 'Bokss — treniņš (atcelts)',
          pg_temp.riga(pg_temp.next_dow(4, 1), '18:00'), pg_temp.riga(pg_temp.next_dow(4, 1), '19:30'), true);

  -- availability
  insert into public.availability_rules (user_id, kind, weekday, start_time, end_time, label)
  select demo, 'available', d, '15:30', '21:30', 'Pēc skolas' from generate_series(1, 5) as d;
  insert into public.availability_rules (user_id, kind, weekday, start_time, end_time, label)
  select demo, 'available', d, '10:00', '20:00', 'Brīvdiena' from generate_series(6, 7) as d;
  insert into public.availability_rules (user_id, kind, weekday, start_time, end_time, label)
  select demo, 'sleep', d, '22:30', '07:00', 'Miegs' from generate_series(1, 7) as d;

  -- study plan for the math PD + sessions
  insert into public.study_plans (user_id, assessment_id, task_id, subject_id, title, status, starts_on, ends_on)
  values (demo, a_mat, t_mat_pd, s_mat, 'Gatavošanās PD: kvadrātfunkcija', 'active', current_date, pg_temp.next_dow(4, 1) - 1)
  returning id into plan;
  insert into public.study_plan_versions (user_id, plan_id, version_number, generated_by, engine_version, input_snapshot, proposal, accepted_at)
  values (demo, plan, 1, 'manual', 'seed', jsonb_build_object('task_id', t_mat_pd),
          jsonb_build_object('sessions', 3), now())
  returning id into plan_v;

  insert into public.study_sessions (user_id, task_id, subject_id, assessment_id, plan_version_id, title, starts_at, ends_at, planned_minutes, status, is_flexible)
  values
    (demo, t_mat_pd, s_mat, a_mat, plan_v, 'PD: grafiki un virsotne',
     pg_temp.riga(current_date + 1, '17:00'), pg_temp.riga(current_date + 1, '17:40'), 40, 'planned', true),
    (demo, t_mat_pd, s_mat, a_mat, plan_v, 'PD: paraugdarbs',
     pg_temp.riga(current_date + 3, '16:00'), pg_temp.riga(current_date + 3, '16:40'), 40, 'planned', true),
    (demo, t_mat_pd, s_mat, a_mat, plan_v, 'PD: kvadrātnevienādības',
     pg_temp.riga(current_date + 5, '17:00'), pg_temp.riga(current_date + 5, '17:40'), 40, 'planned', false);

  insert into public.study_sessions (user_id, task_id, subject_id, title, starts_at, ends_at, planned_minutes, actual_minutes, progress_delta, status, is_locked)
  values
    (demo, t_lit, s_lit, 'Lasīšana: 1.–4. nodaļa',
     pg_temp.riga(current_date - 1, '16:30'), pg_temp.riga(current_date - 1, '17:10'), 40, 45, 15, 'completed', false),
    (demo, t_bio, s_bio, 'Šūnas organoīdi — kartītes',
     pg_temp.riga(current_date - 2, '19:00'), pg_temp.riga(current_date - 2, '19:30'), 30, null, null, 'missed', false),
    (demo, t_dat, s_dat, 'Karātavas: spēles cikls',
     pg_temp.riga(current_date + 2, '15:45'), pg_temp.riga(current_date + 2, '16:45'), 60, null, null, 'planned', true);

  -- grades (Latvian 1–10 scale)
  insert into public.grade_weights (user_id, subject_id, term_id, category, weight) values
    (demo, s_mat, term, 'summative_assessment', 70),
    (demo, s_mat, term, 'homework', 30);

  insert into public.grades (user_id, subject_id, term_id, grading_system, value, category, graded_on, title)
  select demo, g.subject_id, term, 'lv_10', g.value, g.category, current_date - g.days_ago, g.title
  from (values
      (s_mat, 7.0, 'summative_assessment', 60, 'PD: lineāra funkcija'),
      (s_mat, 8.0, 'homework', 41, 'Mājasdarbs: vienādojumu sistēmas'),
      (s_mat, 6.0, 'summative_assessment', 20, 'PD: vienādojumu sistēmas'),
      (s_lv, 8.0, 'summative_assessment', 45, 'Diktāts'),
      (s_lv, 9.0, 'summative_assessment', 15, 'Teksta analīze'),
      (s_en, 9.0, 'summative_assessment', 38, 'Test: Unit 3'),
      (s_en, 10.0, 'summative_assessment', 10, 'Speaking: my hobby'),
      (s_bio, 7.0, 'summative_assessment', 30, 'PD: ekoloģija'),
      (s_fiz, 6.0, 'summative_assessment', 50, 'PD: kinemātika'),
      (s_fiz, 7.0, 'practical_work', 18, 'Laboratorijas darbs: svārsts'),
      (s_kim, 8.0, 'summative_assessment', 25, 'PD: periodiskā tabula'),
      (s_lit, 9.0, 'summative_assessment', 33, 'Mājas lasīšana: “Zvejnieka dēls”'),
      (s_eko, 8.0, 'summative_assessment', 28, 'Tests: pieprasījums un piedāvājums'),
      (s_vest, 7.0, 'summative_assessment', 35, 'PD: pirmā neatkarības perioda Latvija'),
      (s_dat, 10.0, 'practical_work', 40, 'Projekts: kalkulators'),
      (s_dat, 9.0, 'summative_assessment', 12, 'Tests: cikli un saraksti')
    ) as g(subject_id, value, category, days_ago, title);

  insert into public.grades (user_id, subject_id, term_id, grading_system, raw_value, category, graded_on, title)
  values (demo, s_kim, term, 'pass_fail', 'ieskaitīts', 'formative_assessment', current_date - 9, 'Formatīvais darbs: vielu klasifikācija');

  insert into public.academic_goals (user_id, subject_id, term_id, title, target_value, grading_system, target_date)
  values (demo, s_mat, term, 'Matemātikā semestrī vismaz 8', 8, 'lv_10', make_date(school_year + 1, 5, 31)),
         (demo, s_fiz, term, 'Fizikā uzlabot vērtējumu līdz 7', 7, 'lv_10', make_date(school_year + 1, 5, 31));

  -- documents (text note, searchable)
  insert into public.documents (user_id, subject_id, title, description, kind, processing_status, page_count)
  values (demo, s_fiz, 'Fizika — kinemātikas formulu lapa', 'Vienmērīga un vienmērīgi paātrināta kustība, brīvā krišana.',
          'note', 'ready', 1)
  returning id into doc_fiz;
  insert into public.document_chunks (user_id, document_id, chunk_index, page_number, content, token_count) values
    (demo, doc_fiz, 0, 1, 'Vienmērīga kustība: s = v · t. Vienmērīgi paātrināta kustība: v = v0 + a · t; s = v0 · t + a · t² / 2.', 40),
    (demo, doc_fiz, 1, 1, 'Brīvā krišana: g ≈ 9,81 m/s². Krišanas laiks no augstuma h: t = √(2h / g).', 30);

  -- flashcards
  insert into public.flashcard_decks (user_id, subject_id, title, description, color)
  values (demo, s_en, 'Unit 5 vocabulary', 'Angļu valodas 5. nodaļas vārdi', '#0EA5E9')
  returning id into deck_en;
  insert into public.flashcards (user_id, deck_id, front, back, sort_order, due_at, interval_days, repetitions) values
    (demo, deck_en, 'sustainable', 'ilgtspējīgs', 1, now() - interval '1 day', 3, 2),
    (demo, deck_en, 'to commute', 'regulāri braukt uz darbu/skolu', 2, now(), 1, 1),
    (demo, deck_en, 'household', 'mājsaimniecība', 3, now() + interval '2 days', 6, 3),
    (demo, deck_en, 'to reduce', 'samazināt', 4, now(), 0, 0),
    (demo, deck_en, 'waste', 'atkritumi; izšķērdēšana', 5, now(), 0, 0),
    (demo, deck_en, 'renewable energy', 'atjaunojamā enerģija', 6, now() + interval '5 days', 10, 4);

  insert into public.flashcard_decks (user_id, subject_id, title, color)
  values (demo, s_bio, 'Šūnas organoīdi', '#22A06B')
  returning id into deck_bio;
  insert into public.flashcards (user_id, deck_id, front, back, sort_order) values
    (demo, deck_bio, 'Mitohondrijs', 'Šūnas elpošana un ATF sintēze', 1),
    (demo, deck_bio, 'Ribosoma', 'Olbaltumvielu sintēze', 2),
    (demo, deck_bio, 'Hloroplasts', 'Fotosintēze (tikai augu šūnās)', 3),
    (demo, deck_bio, 'Goldži komplekss', 'Vielu pārveide, šķirošana un transports', 4),
    (demo, deck_bio, 'Lizosoma', 'Šūnas “gremošana” ar fermentiem', 5);

  insert into public.flashcard_reviews (user_id, flashcard_id, rating, reviewed_at, previous_interval_days, new_interval_days, previous_ease_factor, new_ease_factor)
  select demo, f.id, 4, now() - interval '4 days', 1, 3, 2.5, 2.5
  from public.flashcards f where f.deck_id = deck_en and f.front = 'sustainable';

  -- backpack
  insert into public.packing_items (user_id, subject_id, label, sort_order) values
    (demo, s_mat, 'Kalkulators un lineāls', 1),
    (demo, s_kim, 'Laboratorijas brilles', 2),
    (demo, s_lit, '“Purva bridējs” grāmata', 3),
    (demo, s_dat, 'Austiņas', 4);
  insert into public.packing_items (user_id, label, weekdays, sort_order) values
    (demo, 'Boksa cimdi un sporta forma', '{2,4}', 5),
    (demo, 'Ģitāras notis', '{3}', 6);

  raise notice 'Werloo demo data loaded for % (%).', demo_email, demo;
end;
$$;
