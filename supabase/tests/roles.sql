-- supabase/tests/roles.sql
-- Proves a normal logged-in user cannot give themselves the admin role.
-- Run against LOCAL Supabase only (it inserts into auth.users). Everything is
-- rolled back at the end, so nothing is left behind.
--
--   supabase db reset
--   psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f supabase/tests/roles.sql
--
-- Expected: five NOTICE lines saying TEST 1..5 PASSED, then FINAL CHECK PASSED.
-- Any failure raises an exception and stops the script.

begin;

-- Setup (as postgres): Mallory, a normal user. The signup trigger gives her 'donor'.
insert into auth.users (id, aud, role, email, raw_user_meta_data)
values ('11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated',
        'mallory@example.test', '{}'::jsonb);

-- Pretend to be Mallory: same role and JWT claim a real login would have.
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;

-- TEST 1: insert an admin role for herself
do $$
begin
  insert into public.user_roles (user_id, role)
  values ('11111111-1111-1111-1111-111111111111', 'admin');
  raise exception 'TEST 1 FAILED: user inserted an admin role';
exception when insufficient_privilege then
  raise notice 'TEST 1 PASSED: insert blocked (%)', sqlerrm;
end $$;

-- TEST 2: change her own donor role to admin
do $$
begin
  update public.user_roles
     set role = 'admin'
   where user_id = '11111111-1111-1111-1111-111111111111';
  raise exception 'TEST 2 FAILED: user updated her role to admin';
exception when insufficient_privilege then
  raise notice 'TEST 2 PASSED: update blocked (%)', sqlerrm;
end $$;

-- TEST 3: sneak it in with an upsert (insert ... on conflict do update)
do $$
begin
  insert into public.user_roles (user_id, role)
  values ('11111111-1111-1111-1111-111111111111', 'donor')
  on conflict (user_id, role) do update set role = 'admin';
  raise exception 'TEST 3 FAILED: upsert succeeded';
exception when insufficient_privilege then
  raise notice 'TEST 3 PASSED: upsert blocked (%)', sqlerrm;
end $$;

-- TEST 4: sign up while claiming admin in the signup metadata
-- (needs postgres to create the user, so step out of Mallory's role briefly)
reset role;
insert into auth.users (id, aud, role, email, raw_user_meta_data)
values ('22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated',
        'eve@example.test', '{"role":"admin","display_name":"Eve"}'::jsonb);

do $$
declare
  admins int;
  donors int;
begin
  select count(*) into admins from public.user_roles
   where user_id = '22222222-2222-2222-2222-222222222222' and role = 'admin';
  select count(*) into donors from public.user_roles
   where user_id = '22222222-2222-2222-2222-222222222222' and role = 'donor';
  if admins = 0 and donors = 1 then
    raise notice 'TEST 4 PASSED: signup metadata claiming admin still produced only donor';
  else
    raise exception 'TEST 4 FAILED: admin rows = %, donor rows = %', admins, donors;
  end if;
end $$;

-- Back to being Mallory
set local role authenticated;

-- TEST 5: call the signup function directly to grant roles
do $$
begin
  perform public.handle_new_user();
  raise exception 'TEST 5 FAILED: user was able to run handle_new_user()';
exception when insufficient_privilege then
  raise notice 'TEST 5 PASSED: function not callable by users (%)', sqlerrm;
end $$;

-- FINAL CHECK: Mallory still has exactly one role (donor) and sees only her own row
do $$
declare
  my_roles text;
  visible  int;
begin
  select string_agg(role::text, ',') into my_roles from public.user_roles
   where user_id = '11111111-1111-1111-1111-111111111111';
  select count(*) into visible from public.user_roles;
  if my_roles = 'donor' and visible = 1 then
    raise notice 'FINAL CHECK PASSED: Mallory is still only a donor and cannot see other users'' roles';
  else
    raise exception 'FINAL CHECK FAILED: roles = %, visible rows = %', my_roles, visible;
  end if;
end $$;

rollback;
