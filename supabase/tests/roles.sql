-- supabase/tests/roles.sql
-- Proves a normal logged-in user cannot give themselves the admin role.
-- pgTAP format, run with:  npx supabase test db
-- Runs against LOCAL Supabase only (it inserts into auth.users).
-- Everything is rolled back at the end, so nothing is left behind.
--
-- Pattern: each attack runs as Mallory (role authenticated) inside a DO block
-- and stores its outcome in a transaction-local setting. We then switch back
-- to postgres and let pgTAP check that setting, because pgTAP's temp tables
-- cannot be written by the authenticated role.
-- Outcome '42501' means "permission denied".

begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

-- Setup (as postgres): Mallory, a normal user. The signup trigger gives her 'donor'.
insert into auth.users (id, aud, role, email, raw_user_meta_data)
values ('11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated',
        'mallory@example.test', '{}'::jsonb);

-- Same JWT claims a real login as Mallory would have.
do $$
begin
  perform set_config('request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
end $$;

-- TEST 1: insert an admin role for herself
set local role authenticated;
do $$
begin
  insert into public.user_roles (user_id, role)
  values ('11111111-1111-1111-1111-111111111111', 'admin');
  perform set_config('test.t1', 'allowed', true);
exception when others then
  perform set_config('test.t1', sqlstate, true);
end $$;
reset role;
select is(current_setting('test.t1', true), '42501',
  'TEST 1: user cannot insert an admin role for herself');

-- TEST 2: change her own donor role to admin
set local role authenticated;
do $$
begin
  update public.user_roles
     set role = 'admin'
   where user_id = '11111111-1111-1111-1111-111111111111';
  perform set_config('test.t2', 'allowed', true);
exception when others then
  perform set_config('test.t2', sqlstate, true);
end $$;
reset role;
select is(current_setting('test.t2', true), '42501',
  'TEST 2: user cannot update her own role to admin');

-- TEST 3: sneak it in with an upsert (insert ... on conflict do update)
set local role authenticated;
do $$
begin
  insert into public.user_roles (user_id, role)
  values ('11111111-1111-1111-1111-111111111111', 'donor')
  on conflict (user_id, role) do update set role = 'admin';
  perform set_config('test.t3', 'allowed', true);
exception when others then
  perform set_config('test.t3', sqlstate, true);
end $$;
reset role;
select is(current_setting('test.t3', true), '42501',
  'TEST 3: user cannot escalate with an upsert');

-- TEST 4: sign up while claiming admin in the signup metadata (as postgres)
insert into auth.users (id, aud, role, email, raw_user_meta_data)
values ('22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated',
        'eve@example.test', '{"role":"admin","display_name":"Eve"}'::jsonb);

select is(
  (select count(*)::int from public.user_roles
    where user_id = '22222222-2222-2222-2222-222222222222' and role = 'admin'),
  0,
  'TEST 4a: signup metadata claiming admin gives no admin role');

select is(
  (select count(*)::int from public.user_roles
    where user_id = '22222222-2222-2222-2222-222222222222' and role = 'donor'),
  1,
  'TEST 4b: signup metadata claiming admin still gives exactly one donor role');

-- TEST 5: call the signup function directly to grant roles
set local role authenticated;
do $$
begin
  perform public.handle_new_user();
  perform set_config('test.t5', 'allowed', true);
exception when others then
  perform set_config('test.t5', sqlstate, true);
end $$;
reset role;
select is(current_setting('test.t5', true), '42501',
  'TEST 5: user cannot call handle_new_user() directly');

-- FINAL CHECK: Mallory still has exactly one role (donor) and sees only her own row
set local role authenticated;
do $$
begin
  perform set_config('test.final_roles',
    coalesce((select string_agg(role::text, ',') from public.user_roles
               where user_id = '11111111-1111-1111-1111-111111111111'), 'none'),
    true);
  perform set_config('test.final_visible',
    (select count(*) from public.user_roles)::text, true);
end $$;
reset role;

select is(current_setting('test.final_roles', true), 'donor',
  'FINAL a: Mallory is still only a donor');

select is(current_setting('test.final_visible', true), '1',
  'FINAL b: Mallory cannot see other users'' roles');

select * from finish();
rollback;