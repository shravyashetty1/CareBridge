-- supabase/tests/audit.sql
-- Tests for migration 003 (audit log). LOCAL Supabase only. Rolled back at the end.
--
--   npx supabase db reset
--   Get-Content supabase/tests/audit.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 3 .. TEST 9 PASSED, then FINAL CHECK PASSED.

begin;

-- Setup as postgres: A is an owner, C is an admin.
insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'authenticated', 'authenticated', 'admin-c@example.test', '{}'::jsonb);
insert into public.user_roles (user_id, role) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'admin');

-- ===============================================================
-- User A registers an institution
-- ===============================================================
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

do $$
declare v uuid;
begin
  v := public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', 'Mrs. Test Caretaker');
  perform set_config('test.inst_a', v::text, true);
end $$;

-- TEST 1: A cannot forge an audit row
do $$
begin
  execute format(
    'insert into public.audit_log (table_name, row_id, field, old_value, new_value) values (%L, %L, %L, %L, %L)',
    'institutions', current_setting('test.inst_a'), 'status', 'pending', 'trusted');
  raise exception 'TEST 1 FAILED: user inserted into audit_log';
exception when insufficient_privilege then
  raise notice 'TEST 1 PASSED: user cannot write audit_log (%)', sqlerrm;
end $$;

-- TEST 2: A cannot read the audit log, not even their own institution's rows
do $$
declare n int;
begin
  select count(*) into n from public.audit_log;
  if n = 0 then
    raise notice 'TEST 2 PASSED: owner sees no audit rows';
  else
    raise exception 'TEST 2 FAILED: owner can see % audit rows', n;
  end if;
end $$;

-- A changes the phone number (not a status change)
update public.institutions set contact_phone = '+911111111111' where id = current_setting('test.inst_a')::uuid;

-- ===============================================================
-- Checks as postgres
-- ===============================================================
reset role;

-- TEST 3: registering wrote exactly one row: NULL -> pending, by A, from the app
do $$
declare r record; n int;
begin
  select count(*) into n from public.audit_log where row_id = current_setting('test.inst_a')::uuid;
  select * into r from public.audit_log where row_id = current_setting('test.inst_a')::uuid;
  if n = 1 and r.old_value is null and r.new_value = 'pending'
     and r.changed_by = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and r.actor_role = 'authenticated' then
    raise notice 'TEST 3 PASSED: registration logged as NULL -> pending by user A';
  else
    raise exception 'TEST 3 FAILED: rows = %, old = %, new = %, by = %, role = %',
      n, r.old_value, r.new_value, r.changed_by, r.actor_role;
  end if;
end $$;

-- TEST 4: changing contact_phone did NOT add an audit row (only status is logged)
do $$
declare n int;
begin
  select count(*) into n from public.audit_log where row_id = current_setting('test.inst_a')::uuid;
  if n = 1 then
    raise notice 'TEST 4 PASSED: non-status update was not logged';
  else
    raise exception 'TEST 4 FAILED: % rows after a phone change', n;
  end if;
end $$;

-- TEST 5: an admin status change is logged with who, old, new and the reason
-- (simulates a future admin function: admin C's login, reason set first)
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
select set_config('carebridge.audit_reason', 'JJ Act certificate and NGO Darpan ID checked', true);

update public.institutions
   set status = 'verified_docs',
       verified_by = 'cccccccc-cccc-cccc-cccc-cccccccccccc',
       verified_at = now(),
       expires_at = now() + interval '12 months'
 where id = current_setting('test.inst_a')::uuid;

do $$
declare r record;
begin
  select * into r from public.audit_log
   where row_id = current_setting('test.inst_a')::uuid
   order by id desc limit 1;
  if r.old_value = 'pending' and r.new_value = 'verified_docs'
     and r.changed_by = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
     and r.reason = 'JJ Act certificate and NGO Darpan ID checked' then
    raise notice 'TEST 5 PASSED: pending -> verified_docs logged with admin and reason';
  else
    raise exception 'TEST 5 FAILED: old = %, new = %, by = %, reason = %',
      r.old_value, r.new_value, r.changed_by, r.reason;
  end if;
end $$;

-- TEST 6: setting the same status again adds no row
update public.institutions set status = 'verified_docs' where id = current_setting('test.inst_a')::uuid;

do $$
declare n int;
begin
  select count(*) into n from public.audit_log where row_id = current_setting('test.inst_a')::uuid;
  if n = 2 then
    raise notice 'TEST 6 PASSED: no row when the status did not actually change';
  else
    raise exception 'TEST 6 FAILED: % rows', n;
  end if;
end $$;

-- TEST 7: a change made by hand in SQL (no app login) is still logged, as postgres
select set_config('request.jwt.claims', '', true);
select set_config('carebridge.audit_reason', '', true);
update public.institutions set status = 'suspended' where id = current_setting('test.inst_a')::uuid;

do $$
declare r record;
begin
  select * into r from public.audit_log
   where row_id = current_setting('test.inst_a')::uuid
   order by id desc limit 1;
  if r.new_value = 'suspended' and r.changed_by is null and r.actor_role = 'postgres' then
    raise notice 'TEST 7 PASSED: hand edit logged with actor_role = postgres';
  else
    raise exception 'TEST 7 FAILED: new = %, by = %, role = %', r.new_value, r.changed_by, r.actor_role;
  end if;
end $$;

-- TEST 8: even postgres cannot edit or delete history
do $$
declare blocked int := 0;
begin
  begin
    update public.audit_log set new_value = 'trusted';
    raise exception 'TEST 8 FAILED: audit row was updated';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    delete from public.audit_log;
    raise exception 'TEST 8 FAILED: audit row was deleted';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  raise notice 'TEST 8 PASSED: update and delete blocked even for postgres (% of 2)', blocked;
end $$;

-- ===============================================================
-- Admin C (logged in through the app)
-- ===============================================================
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
set local role authenticated;

-- TEST 9: admin can read the history but not change it
do $$
declare n int; blocked int := 0;
begin
  select count(*) into n from public.audit_log where row_id = current_setting('test.inst_a')::uuid;
  begin
    update public.audit_log set reason = 'edited';
    raise exception 'TEST 9 FAILED: admin updated an audit row';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    delete from public.audit_log;
    raise exception 'TEST 9 FAILED: admin deleted an audit row';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  if n = 3 and blocked = 2 then
    raise notice 'TEST 9 PASSED: admin reads all 3 rows and cannot change them';
  else
    raise exception 'TEST 9 FAILED: admin sees % rows, blocked = %', n, blocked;
  end if;
end $$;

-- ===============================================================
-- Anonymous visitors
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

do $$
begin
  perform count(*) from public.audit_log;
  raise exception 'FINAL CHECK FAILED: anon can read audit_log';
exception when insufficient_privilege then
  raise notice 'FINAL CHECK PASSED: anonymous visitors cannot read audit_log';
end $$;

rollback;
