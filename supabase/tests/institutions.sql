-- supabase/tests/institutions.sql
-- Attacks on migration 002 (institutions, documents, storage), as a malicious user.
-- LOCAL Supabase only (it inserts into auth.users and storage.objects). Rolled back at the end.
--
--   npx supabase db reset
--   Get-Content supabase/tests/institutions.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 17 PASSED, then FINAL CHECK PASSED. Any failure raises an exception.
-- The "select set_config(...)" rows are just the script switching users.

begin;

-- Setup as postgres: A and B are two normal users, C is an admin.
insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'owner-b@example.test', '{}'::jsonb),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'authenticated', 'authenticated', 'admin-c@example.test', '{}'::jsonb);
insert into public.user_roles (user_id, role) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'admin');

-- ===============================================================
-- Act as user A (owner of Test Home A)
-- ===============================================================
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 1: register_institution creates a PENDING institution and the institution role
do $$
declare v uuid; s text;
begin
  v := public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', 'Mrs. Test Caretaker');
  perform set_config('test.inst_a', v::text, true);
  select status::text into s from public.institutions where id = v;
  if s = 'pending'
     and exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'institution') then
    raise notice 'TEST 1 PASSED: registered as pending and got the institution role';
  else
    raise exception 'TEST 1 FAILED: status = %', s;
  end if;
end $$;

-- TEST 2: registering a second institution with the same account is refused
do $$
begin
  perform public.register_institution('Second Home', 'orphanage', '2 Fake Street', 12.9, 77.5, '+911234567891', 'Mr. Second Contact');
  raise exception 'TEST 2 FAILED: second institution was created';
exception when unique_violation then
  raise notice 'TEST 2 PASSED: second registration blocked (%)', sqlerrm;
end $$;

-- TEST 3: inserting directly into institutions (pretending to be verified) is blocked
do $$
begin
  insert into public.institutions (owner_id, name, type, address, location, contact_phone, status)
  values (auth.uid(), 'Direct Insert', 'orphanage', '3 Fake Street', 'SRID=4326;POINT(77 12)', '+911234567892', 'verified_visited');
  raise exception 'TEST 3 FAILED: direct insert succeeded';
exception when insufficient_privilege then
  raise notice 'TEST 3 PASSED: direct insert blocked (%)', sqlerrm;
end $$;

-- TEST 4: the owner cannot change status, verification fields, owner, name, type, address or location
do $$
declare
  stmts text[] := array[
    'status = ''trusted''',
    'verified_by = auth.uid()',
    'verified_at = now()',
    'expires_at = now() + interval ''1 year''',
    'owner_id = gen_random_uuid()',
    'name = ''Renamed Home''',
    'type = ''old_age_home''',
    'address = ''Somewhere Else, Faketown''',
    'location = ''SRID=4326;POINT(0 0)'''
  ];
  s text;
  blocked int := 0;
begin
  foreach s in array stmts loop
    begin
      execute format('update public.institutions set %s where id = %L', s, current_setting('test.inst_a'));
      raise exception 'TEST 4 FAILED: update of "%" succeeded', s;
    exception when insufficient_privilege then
      blocked := blocked + 1;
    end;
  end loop;
  raise notice 'TEST 4 PASSED: all % protected columns blocked', blocked;
end $$;

-- TEST 5: the owner CAN update contact_phone (so the lock is not simply "nothing works")
do $$
declare n int;
begin
  update public.institutions set contact_phone = '+911111111111' where id = current_setting('test.inst_a')::uuid;
  get diagnostics n = row_count;
  if n = 1 then
    raise notice 'TEST 5 PASSED: owner can update contact_phone';
  else
    raise exception 'TEST 5 FAILED: rows updated = %', n;
  end if;
end $$;

-- ===============================================================
-- Act as user B (owner of Test Home B)
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

do $$
declare v uuid;
begin
  v := public.register_institution('Test Home B', 'old_age_home', '9 Fake Road, Faketown', 12.98, 77.60, '+912222222222', 'Mr. Test Manager');
  perform set_config('test.inst_b', v::text, true);
end $$;

-- TEST 6: B sees only their own institution, not A's
do $$
declare n int;
begin
  select count(*) into n from public.institutions;
  if n = 1
     and exists (select 1 from public.institutions where id = current_setting('test.inst_b')::uuid)
     and not public.is_admin() then
    raise notice 'TEST 6 PASSED: B sees only Test Home B and is not an admin';
  else
    raise exception 'TEST 6 FAILED: B can see % institutions', n;
  end if;
end $$;

-- TEST 7: B cannot update A's institution (the row is invisible, so 0 rows change)
do $$
declare n int;
begin
  update public.institutions set contact_phone = '+919999999999' where id = current_setting('test.inst_a')::uuid;
  get diagnostics n = row_count;
  if n = 0 then
    raise notice 'TEST 7 PASSED: B cannot update A''s institution';
  else
    raise exception 'TEST 7 FAILED: B changed % rows', n;
  end if;
end $$;

-- TEST 8: B cannot add a document row to A's institution
do $$
begin
  execute format(
    'insert into public.institution_documents (institution_id, doc_type, file_path) values (%L, %L, %L)',
    current_setting('test.inst_a'), 'jj_act_registration', current_setting('test.inst_a') || '/fake.pdf');
  raise exception 'TEST 8 FAILED: B inserted a document for A''s institution';
exception when insufficient_privilege then
  raise notice 'TEST 8 PASSED: B cannot add documents to A''s institution (%)', sqlerrm;
end $$;

-- ===============================================================
-- Back to user A: documents
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 9: A can add a document to their own institution, with a path inside their own folder
do $$
begin
  execute format(
    'insert into public.institution_documents (institution_id, doc_type, file_path) values (%L, %L, %L)',
    current_setting('test.inst_a'), 'jj_act_registration', current_setting('test.inst_a') || '/jj_act_registration-cert.pdf');
  raise notice 'TEST 9 PASSED: A can add a document to their own institution';
end $$;

-- TEST 10: A cannot point a document at another institution's folder
do $$
begin
  execute format(
    'insert into public.institution_documents (institution_id, doc_type, file_path) values (%L, %L, %L)',
    current_setting('test.inst_a'), 'legal_entity_registration', current_setting('test.inst_b') || '/stolen.pdf');
  raise exception 'TEST 10 FAILED: a document with a foreign folder path was accepted';
exception when check_violation then
  raise notice 'TEST 10 PASSED: path outside own folder rejected (%)', sqlerrm;
end $$;

-- TEST 11: A cannot approve their own document at insert time (result / reviewed_by are not writable)
do $$
begin
  execute format(
    'insert into public.institution_documents (institution_id, doc_type, file_path, result) values (%L, %L, %L, %L)',
    current_setting('test.inst_a'), 'ngo_darpan_id', current_setting('test.inst_a') || '/ngo_darpan_id-x.pdf', 'accepted');
  raise exception 'TEST 11 FAILED: owner set result = accepted';
exception when insufficient_privilege then
  raise notice 'TEST 11 PASSED: owner cannot set result at insert (%)', sqlerrm;
end $$;

-- TEST 12: A cannot update or delete document rows afterwards
do $$
declare blocked int := 0;
begin
  begin
    update public.institution_documents set result = 'accepted';
    raise exception 'TEST 12 FAILED: owner updated a document';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    delete from public.institution_documents;
    raise exception 'TEST 12 FAILED: owner deleted a document';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  raise notice 'TEST 12 PASSED: update and delete both blocked (% of 2)', blocked;
end $$;

-- TEST 13: A uploads a file into their own storage folder
do $$
begin
  insert into storage.objects (bucket_id, name)
  values ('institution-docs', current_setting('test.inst_a') || '/jj_act_registration-cert.pdf');
  raise notice 'TEST 13 PASSED: A can upload to their own folder';
end $$;

-- ===============================================================
-- Back to user B: try to read A's documents and files
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 14: B cannot see A's document rows
do $$
declare n int;
begin
  select count(*) into n from public.institution_documents;
  if n = 0 then
    raise notice 'TEST 14 PASSED: B sees no document rows';
  else
    raise exception 'TEST 14 FAILED: B can see % document rows', n;
  end if;
end $$;

-- TEST 15: B cannot see or list A's file, even though they can name the exact path
do $$
declare n int;
begin
  select count(*) into n from storage.objects
   where bucket_id = 'institution-docs'
     and name = current_setting('test.inst_a') || '/jj_act_registration-cert.pdf';
  if n = 0 then
    raise notice 'TEST 15 PASSED: B cannot read A''s file by exact path';
  else
    raise exception 'TEST 15 FAILED: B can see A''s file';
  end if;
end $$;

-- TEST 16: B cannot upload into A's folder
do $$
begin
  insert into storage.objects (bucket_id, name)
  values ('institution-docs', current_setting('test.inst_a') || '/evil.pdf');
  raise exception 'TEST 16 FAILED: B uploaded into A''s folder';
exception when insufficient_privilege then
  raise notice 'TEST 16 PASSED: B cannot upload into A''s folder (%)', sqlerrm;
end $$;

-- ===============================================================
-- Admin C can read everything (and the helper reads user_roles)
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
set local role authenticated;

-- (counts only this test's rows, so seed data added later won't break it)
do $$
declare i int; d int; o int;
begin
  select count(*) into i from public.institutions
   where id in (current_setting('test.inst_a')::uuid, current_setting('test.inst_b')::uuid);
  select count(*) into d from public.institution_documents
   where institution_id = current_setting('test.inst_a')::uuid;
  select count(*) into o from storage.objects
   where bucket_id = 'institution-docs' and name like current_setting('test.inst_a') || '/%';
  if public.is_admin() and i = 2 and d = 1 and o = 1 then
    raise notice 'TEST 17 PASSED: admin sees both institutions, the document row and the file';
  else
    raise exception 'TEST 17 FAILED: admin = %, institutions = %, documents = %, files = %', public.is_admin(), i, d, o;
  end if;
end $$;

-- ===============================================================
-- Anonymous visitors (not logged in) get nothing
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

do $$
begin
  perform count(*) from public.institutions;
  raise exception 'FINAL CHECK FAILED: anon can read institutions';
exception when insufficient_privilege then
  null;
end $$;

do $$
begin
  perform count(*) from public.institution_documents;
  raise exception 'FINAL CHECK FAILED: anon can read documents';
exception when insufficient_privilege then
  null;
end $$;

-- Final state checks, as postgres
reset role;

do $$
declare s text; is_public boolean;
begin
  select status::text into s from public.institutions where id = current_setting('test.inst_a')::uuid;
  select public into is_public from storage.buckets where id = 'institution-docs';
  if s = 'pending' and is_public = false then
    raise notice 'FINAL CHECK PASSED: A is still pending, the bucket is private, anon sees nothing';
  else
    raise exception 'FINAL CHECK FAILED: status = %, bucket public = %', s, is_public;
  end if;
end $$;

rollback;
