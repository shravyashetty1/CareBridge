-- supabase/tests/expiry.sql
-- Tests for migration 012 (automatic expiry). LOCAL Supabase only. Rolled back at the end.
--
--   npx supabase db reset
--   Get-Content supabase/tests/expiry.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 6 PASSED.
-- People: A = verified orphanage, D = donor only.

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'authenticated', 'authenticated', 'donor-d@example.test', '{}'::jsonb);

-- A registers an orphanage, then it is verified by hand
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', 'Mrs. Test Caretaker');
  perform set_config('test.inst_a', v::text, true);
end $$;
reset role;
update public.institutions set status = 'verified_docs' where id = current_setting('test.inst_a')::uuid;

-- Posts, created as postgres. The surplus that will be "already expired" is
-- created with a future date, then moved into the past with the check trigger
-- switched off (only inside this rolled-back test).
do $$
declare a uuid := current_setting('test.inst_a')::uuid;
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
  values (a, 'surplus', 'cooked_food', 'Old rice meals', 10, 'pieces', 'low', now() + interval '1 hour', 'open')
  returning id into v;
  perform set_config('test.surplus_old', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
  values (a, 'surplus', 'cooked_food', 'Fresh meals', 10, 'pieces', 'low', now() + interval '2 days', 'open')
  returning id into v;
  perform set_config('test.surplus_fresh', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
  values (a, 'need', 'clothes', 'Winter jackets', 5, 'pieces', 'urgent', now() - interval '1 day', 'open')
  returning id into v;
  perform set_config('test.need_late', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
  values (a, 'need', 'clothes', 'School shoes', 5, 'pairs', 'medium', null, 'open')
  returning id into v;
  perform set_config('test.need_nodate', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
  values (a, 'need', 'clothes', 'Old closed need', 5, 'pieces', 'low', now() - interval '3 days', 'closed')
  returning id into v;
  perform set_config('test.need_closed', v::text, true);
end $$;

alter table public.posts disable trigger posts_before_write;
update public.posts set expires_at = now() - interval '1 hour' where id = current_setting('test.surplus_old')::uuid;
alter table public.posts enable trigger posts_before_write;

-- TEST 1: expire_posts marks past-dated open posts (surplus and need) as expired
do $$
declare n int; s1 text; s2 text;
begin
  n := public.expire_posts();
  select status into s1 from public.posts where id = current_setting('test.surplus_old')::uuid;
  select status into s2 from public.posts where id = current_setting('test.need_late')::uuid;
  if n = 2 and s1 = 'expired' and s2 = 'expired' then
    raise notice 'TEST 1 PASSED: 2 past-dated open posts marked expired (surplus and need)';
  else
    raise exception 'TEST 1 FAILED: n=%, surplus=%, need=%', n, s1, s2;
  end if;
end $$;

-- TEST 2: posts still in date, or with no date, stay open
do $$
declare s1 text; s2 text;
begin
  select status into s1 from public.posts where id = current_setting('test.surplus_fresh')::uuid;
  select status into s2 from public.posts where id = current_setting('test.need_nodate')::uuid;
  if s1 = 'open' and s2 = 'open' then
    raise notice 'TEST 2 PASSED: in-date and undated posts stay open';
  else
    raise exception 'TEST 2 FAILED: fresh=%, no date=%', s1, s2;
  end if;
end $$;

-- TEST 3: a closed post keeps its status, and a second run changes nothing
do $$
declare n int; s text;
begin
  n := public.expire_posts();
  select status into s from public.posts where id = current_setting('test.need_closed')::uuid;
  if n = 0 and s = 'closed' then
    raise notice 'TEST 3 PASSED: closed post untouched; second run changes 0';
  else
    raise exception 'TEST 3 FAILED: second run changed %, closed post is %', n, s;
  end if;
end $$;

-- TEST 4: the scheduled job exists
do $$
declare n int;
begin
  select count(*) into n from cron.job where jobname = 'expire-posts' and schedule = '*/15 * * * *';
  if n = 1 then
    raise notice 'TEST 4 PASSED: cron job expire-posts runs every 15 minutes';
  else
    raise exception 'TEST 4 FAILED: found % expire-posts jobs', n;
  end if;
end $$;

-- TEST 5: app users can't run expire_posts
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform public.expire_posts();
  raise exception 'TEST 5 FAILED: a signed-in user ran expire_posts';
exception when insufficient_privilege then
  raise notice 'TEST 5 PASSED: signed-in users cannot run expire_posts';
end $$;

-- TEST 6: the home can't turn its expired post back to open
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  update public.posts set status = 'open' where id = current_setting('test.need_late')::uuid;
  raise exception 'TEST 6 FAILED: the home reopened an expired post';
exception when insufficient_privilege then
  raise notice 'TEST 6 PASSED: an expired post cannot be reopened by the home';
end $$;

rollback;
