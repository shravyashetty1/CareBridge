-- supabase/tests/required_documents.sql
-- Tests for migration 005 (document checklist). LOCAL Supabase only. Rolled back at the end.
--
--   Get-Content supabase/tests/required_documents.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 6 PASSED.

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb);

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 1: a signed-in user can read the checklist for both types
do $$
declare o int; o_req int; h int; h_req int;
begin
  select count(*), count(*) filter (where required) into o, o_req
    from public.required_documents where institution_type = 'orphanage';
  select count(*), count(*) filter (where required) into h, h_req
    from public.required_documents where institution_type = 'old_age_home';
  if o = 5 and o_req = 3 and h = 2 and h_req = 1 then
    raise notice 'TEST 1 PASSED: orphanage 5 docs (3 required), old-age home 2 docs (1 required)';
  else
    raise exception 'TEST 1 FAILED: orphanage %/%, old-age home %/%', o, o_req, h, h_req;
  end if;
end $$;

-- TEST 2: users cannot change the checklist
do $$
declare blocked int := 0;
begin
  begin
    insert into public.required_documents (institution_type, doc_type, label, required)
    values ('orphanage', 'anything_goes', 'Anything', false);
    raise exception 'TEST 2 FAILED: user added a document type';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    update public.required_documents set required = false;
    raise exception 'TEST 2 FAILED: user made documents optional';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    delete from public.required_documents;
    raise exception 'TEST 2 FAILED: user deleted the checklist';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  raise notice 'TEST 2 PASSED: insert, update and delete all blocked (% of 3)', blocked;
end $$;

-- A registers an orphanage
do $$
declare v uuid;
begin
  v := public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', 'Mrs. Test Caretaker');
  perform set_config('test.inst_a', v::text, true);
end $$;

-- TEST 3: an orphanage cannot upload an old-age-home-only document type
do $$
begin
  execute format(
    'insert into public.institution_documents (institution_id, doc_type, file_path) values (%L, %L, %L)',
    current_setting('test.inst_a'), 'state_registration', current_setting('test.inst_a') || '/state_registration-x.pdf');
  raise exception 'TEST 3 FAILED: orphanage added an old-age-home document type';
exception when insufficient_privilege then
  raise notice 'TEST 3 PASSED: wrong document type for this institution refused';
end $$;

-- TEST 4: a made-up document type is refused
do $$
begin
  execute format(
    'insert into public.institution_documents (institution_id, doc_type, file_path) values (%L, %L, %L)',
    current_setting('test.inst_a'), 'fake_document', current_setting('test.inst_a') || '/fake_document-x.pdf');
  raise exception 'TEST 4 FAILED: made-up document type accepted';
exception when insufficient_privilege then
  raise notice 'TEST 4 PASSED: made-up document type refused';
end $$;

-- TEST 5: a document on the orphanage checklist is accepted
do $$
begin
  execute format(
    'insert into public.institution_documents (institution_id, doc_type, file_path) values (%L, %L, %L)',
    current_setting('test.inst_a'), 'ngo_darpan_id', current_setting('test.inst_a') || '/ngo_darpan_id-x.pdf');
  raise notice 'TEST 5 PASSED: checklist document accepted';
end $$;

-- TEST 6 (changed in 010): anonymous visitors CAN read the checklist
-- (the Register page shows it before the account exists) but still cannot change it
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

do $$
declare n int; blocked int := 0;
begin
  select count(*) into n from public.required_documents;
  if n <> 7 then
    raise exception 'TEST 6 FAILED: anon sees % checklist rows, expected 7', n;
  end if;
  begin
    insert into public.required_documents (institution_type, doc_type, label, required)
    values ('orphanage', 'anon_doc', 'Anon doc', false);
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    update public.required_documents set required = false;
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    delete from public.required_documents;
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  if blocked = 3 then
    raise notice 'TEST 6 PASSED: anonymous visitors can read the checklist (7 rows) but not change it';
  else
    raise exception 'TEST 6 FAILED: anon changed the checklist (% of 3 blocked)', blocked;
  end if;
end $$;

rollback;
