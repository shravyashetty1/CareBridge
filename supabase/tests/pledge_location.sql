-- supabase/tests/pledge_location.sql
-- Tests for migration 013 (map pin in get_pledge_contact). LOCAL Supabase only. Rolled back at the end.
--
--   npx supabase db reset
--   Get-Content supabase/tests/pledge_location.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 4 PASSED.
-- People: A = verified orphanage, D = donor who pledges, E = another donor.

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'authenticated', 'authenticated', 'donor-d@example.test', '{}'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'authenticated', 'authenticated', 'donor-e@example.test', '{}'::jsonb);

-- A registers an orphanage at a known spot, then it is verified by hand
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

do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'clothes', 'Winter sweaters', 10, 'pieces', 'urgent', 'open')
  returning id into v;
  perform set_config('test.need', v::text, true);
end $$;

-- D pledges 4
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.create_pledge(current_setting('test.need')::uuid, 4);
  perform set_config('test.pledge', v::text, true);
end $$;

-- TEST 1: the pledger gets the pin, matching what the home registered
do $$
declare r record;
begin
  select * into r from public.get_pledge_contact(current_setting('test.pledge')::uuid);
  if r.lat is not null and abs(r.lat - 12.9716) < 0.00001 and abs(r.lng - 77.5946) < 0.00001
     and r.institution_name = 'Test Home A' then
    raise notice 'TEST 1 PASSED: pledger sees the pin (%, %)', r.lat, r.lng;
  else
    raise exception 'TEST 1 FAILED: %', to_jsonb(r);
  end if;
end $$;

-- TEST 2: another donor gets nothing
reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform * from public.get_pledge_contact(current_setting('test.pledge')::uuid);
  raise exception 'TEST 2 FAILED: another donor read the location';
exception when insufficient_privilege then
  raise notice 'TEST 2 PASSED: another donor is refused (%)', sqlerrm;
end $$;

-- TEST 3: a visitor who is not signed in cannot even call it
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
do $$
begin
  perform * from public.get_pledge_contact(current_setting('test.pledge')::uuid);
  raise exception 'TEST 3 FAILED: anon read the location';
exception when insufficient_privilege then
  raise notice 'TEST 3 PASSED: anon is refused (%)', sqlerrm;
end $$;

-- TEST 4: after D cancels, D gets nothing either
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform public.transition_pledge(current_setting('test.pledge')::uuid, 'cancel');
  perform * from public.get_pledge_contact(current_setting('test.pledge')::uuid);
  raise exception 'TEST 4 FAILED: location still shown after cancelling';
exception when insufficient_privilege then
  raise notice 'TEST 4 PASSED: cancelled pledge shows no location (%)', sqlerrm;
end $$;

rollback;
