-- supabase/tests/service_role.sql
-- Tests for migration 011 (service_role grants). LOCAL Supabase only. Rolled back at the end.
--
--   Get-Content supabase/tests/service_role.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 3 PASSED.

begin;

set local role service_role;

-- TEST 1: the service role can read the main tables
do $$
begin
  perform count(*) from public.institutions;
  perform count(*) from public.posts;
  perform count(*) from public.pledges;
  perform count(*) from public.matches;
  perform count(*) from public.audit_log;
  raise notice 'TEST 1 PASSED: service_role reads institutions, posts, pledges, matches, audit_log';
exception when insufficient_privilege then
  raise exception 'TEST 1 FAILED: service_role cannot read a table (%)', sqlerrm;
end $$;

-- TEST 2: the service role can change institutions (the seed marks demo homes verified)
do $$
begin
  update public.institutions set status = status where false;
  raise notice 'TEST 2 PASSED: service_role may update institutions';
exception when insufficient_privilege then
  raise exception 'TEST 2 FAILED: service_role cannot update institutions';
end $$;

-- TEST 3: audit_log stays trigger-only, even for the service role
do $$
declare blocked int := 0;
begin
  begin
    insert into public.audit_log (table_name, row_id, field, old_value, new_value)
    values ('institutions', gen_random_uuid(), 'status', 'pending', 'trusted');
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    update public.audit_log set reason = 'edited' where false;
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    delete from public.audit_log where false;
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  if blocked = 3 then
    raise notice 'TEST 3 PASSED: service_role cannot insert, update or delete audit_log';
  else
    raise exception 'TEST 3 FAILED: service_role wrote audit_log (% of 3 blocked)', blocked;
  end if;
end $$;

rollback;
