-- supabase/tests/contact_person.sql
-- Tests for migration 004 (contact person). LOCAL Supabase only. Rolled back at the end.
--
--   Get-Content supabase/tests/contact_person.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 6 PASSED.

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'owner-b@example.test', '{}'::jsonb);

-- ===============================================================
-- User A
-- ===============================================================
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 1: registering without a contact person is refused
do $$
begin
  perform public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', null);
  raise exception 'TEST 1 FAILED: registered without a contact person';
exception when invalid_parameter_value then
  raise notice 'TEST 1 PASSED: missing contact person refused (%)', sqlerrm;
end $$;

-- TEST 2: a blank contact person ("   ") is refused too
do $$
begin
  perform public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', '   ');
  raise exception 'TEST 2 FAILED: registered with a blank contact person';
exception when invalid_parameter_value then
  raise notice 'TEST 2 PASSED: blank contact person refused (%)', sqlerrm;
end $$;

-- TEST 3: registering with a contact person stores it (trimmed)
do $$
declare v uuid; c text;
begin
  v := public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', '  Mrs. Test Caretaker ');
  perform set_config('test.inst_a', v::text, true);
  select contact_person into c from public.institutions where id = v;
  if c = 'Mrs. Test Caretaker' then
    raise notice 'TEST 3 PASSED: contact person stored as "%"', c;
  else
    raise exception 'TEST 3 FAILED: contact_person = "%"', c;
  end if;
end $$;

-- TEST 4: the owner can change the contact person (staff change)
do $$
declare n int;
begin
  update public.institutions set contact_person = 'Mr. New Manager' where id = current_setting('test.inst_a')::uuid;
  get diagnostics n = row_count;
  if n = 1 then
    raise notice 'TEST 4 PASSED: owner can update contact_person';
  else
    raise exception 'TEST 4 FAILED: rows updated = %', n;
  end if;
end $$;

-- TEST 5: the new grant did not unlock other columns (name is still protected)
do $$
begin
  update public.institutions set name = 'Renamed Home' where id = current_setting('test.inst_a')::uuid;
  raise exception 'TEST 5 FAILED: owner renamed the institution';
exception when insufficient_privilege then
  raise notice 'TEST 5 PASSED: name is still locked (%)', sqlerrm;
end $$;

-- ===============================================================
-- User B
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 6: another user cannot change A's contact person
do $$
declare n int;
begin
  update public.institutions set contact_person = 'Fake Person' where id = current_setting('test.inst_a')::uuid;
  get diagnostics n = row_count;
  if n = 0 then
    raise notice 'TEST 6 PASSED: B cannot change A''s contact person';
  else
    raise exception 'TEST 6 FAILED: B changed % rows', n;
  end if;
end $$;

rollback;
