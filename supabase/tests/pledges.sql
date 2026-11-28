-- supabase/tests/pledges.sql
-- Tests for migration 007 (admin actions, pledges, state machine, contact sharing).
-- LOCAL Supabase only. Rolled back at the end.
--
--   npx supabase db reset
--   Get-Content supabase/tests/pledges.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 26 PASSED, then FINAL CHECK PASSED.
-- People: A = orphanage (receives), B = old-age home (gives from surplus), C = admin,
--         D = donor, E = stranger, F = a home that gets rejected.

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'owner-b@example.test', '{}'::jsonb),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'authenticated', 'authenticated', 'admin-c@example.test', '{}'::jsonb),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'authenticated', 'authenticated', 'donor-d@example.test', '{"display_name":"Donor Dev"}'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'authenticated', 'authenticated', 'stranger-e@example.test', '{}'::jsonb),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'authenticated', 'authenticated', 'owner-f@example.test', '{}'::jsonb);
insert into public.user_roles (user_id, role) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'admin');

-- Three homes register (all pending)
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  perform set_config('test.inst_a', public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', 'Mrs. Test Caretaker')::text, true);
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  perform set_config('test.inst_b', public.register_institution('Test Home B', 'old_age_home', '9 Fake Road, Faketown', 12.98, 77.60, '+912222222222', 'Mr. Test Manager')::text, true);
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"ffffffff-ffff-ffff-ffff-ffffffffffff","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  perform set_config('test.inst_f', public.register_institution('Suspicious Home F', 'orphanage', '5 Fake Lane, Faketown', 12.95, 77.58, '+913333333333', 'Mr. Unknown')::text, true);
end $$;

-- ===============================================================
-- Admin actions
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 1: a home cannot approve itself
do $$
begin
  perform public.approve_institution(current_setting('test.inst_a')::uuid, 'Trust me');
  raise exception 'TEST 1 FAILED: home approved itself';
exception when insufficient_privilege then
  raise notice 'TEST 1 PASSED: non-admin cannot approve (%)', sqlerrm;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
set local role authenticated;

-- TEST 2: admin approves A: verified for 12 months, approver recorded, reason in the audit log
do $$
declare r record; a record;
begin
  perform public.approve_institution(current_setting('test.inst_a')::uuid, 'Docs checked');
  select status::text as status, verified_by, expires_at into r
    from public.institutions where id = current_setting('test.inst_a')::uuid;
  select new_value, reason, changed_by into a
    from public.audit_log where row_id = current_setting('test.inst_a')::uuid order by id desc limit 1;
  if r.status = 'verified_docs'
     and r.verified_by = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
     and r.expires_at between now() + interval '364 days' and now() + interval '366 days'
     and a.new_value = 'verified_docs' and a.reason = 'Docs checked'
     and a.changed_by = 'cccccccc-cccc-cccc-cccc-cccccccccccc' then
    raise notice 'TEST 2 PASSED: approved for 12 months, logged with reason';
  else
    raise exception 'TEST 2 FAILED: status = %, by = %, expires = %, audit = %/%',
      r.status, r.verified_by, r.expires_at, a.new_value, a.reason;
  end if;
end $$;

-- TEST 3: approving an already verified home is refused
do $$
begin
  perform public.approve_institution(current_setting('test.inst_a')::uuid, 'Again');
  raise exception 'TEST 3 FAILED: approved twice';
exception when object_not_in_prerequisite_state then
  raise notice 'TEST 3 PASSED: cannot approve twice (%)', sqlerrm;
end $$;

-- TEST 4: rejecting needs a reason; a rejected (suspended) home cannot then be approved
do $$
declare s text;
begin
  begin
    perform public.reject_institution(current_setting('test.inst_f')::uuid, '');
    raise exception 'TEST 4 FAILED: rejected without a reason';
  exception when invalid_parameter_value then null;
  end;
  perform public.reject_institution(current_setting('test.inst_f')::uuid, 'Registration number does not exist');
  select status::text into s from public.institutions where id = current_setting('test.inst_f')::uuid;
  begin
    perform public.approve_institution(current_setting('test.inst_f')::uuid, 'Oops');
    raise exception 'TEST 4 FAILED: suspended home was approved';
  exception when object_not_in_prerequisite_state then null;
  end;
  if s = 'suspended' then
    raise notice 'TEST 4 PASSED: reject needs a reason, and a suspended home stays suspended';
  else
    raise exception 'TEST 4 FAILED: status = %', s;
  end if;
end $$;

-- Admin approves B too
select public.approve_institution(current_setting('test.inst_b')::uuid, 'Docs checked');

reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

-- TEST 5: a donor cannot reject a home
do $$
begin
  perform public.reject_institution(current_setting('test.inst_b')::uuid, 'I do not like them');
  raise exception 'TEST 5 FAILED: donor rejected a home';
exception when insufficient_privilege then
  raise notice 'TEST 5 PASSED: non-admin cannot reject (%)', sqlerrm;
end $$;

-- ===============================================================
-- Posts for the pledges
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'clothes', 'Winter sweaters', 10, 'pieces', 'urgent', 'open')
  returning id into v;
  perform set_config('test.need', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'surplus', 'hygiene', 'Soap bars', 50, 'pieces', 'open')
  returning id into v;
  perform set_config('test.surplus_a', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'school_supplies', 'Notebook sets', 5, 'sets', 'draft')
  returning id into v;
  perform set_config('test.need2', v::text, true);
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_b')::uuid, 'surplus', 'clothes', 'Old sweaters', 20, 'pieces', 'open')
  returning id into v;
  perform set_config('test.surplus_b', v::text, true);
end $$;

-- ===============================================================
-- Donor D pledges
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

-- TEST 6: a donor pledges 4 of the 10 sweaters; the pledge carries readable snapshots
do $$
declare v uuid; r record;
begin
  v := public.create_pledge(current_setting('test.need')::uuid, 4);
  perform set_config('test.p1', v::text, true);
  select status::text as status, need_item, receiving_institution_name, pledger_name into r
    from public.pledges where id = v;
  if r.status = 'pledged' and r.need_item = 'Winter sweaters'
     and r.receiving_institution_name = 'Test Home A' and r.pledger_name = 'Donor Dev' then
    raise notice 'TEST 6 PASSED: pledge created with status pledged';
  else
    raise exception 'TEST 6 FAILED: %', to_jsonb(r);
  end if;
end $$;

-- TEST 7: Browse now shows 6 still needed
do $$
declare rem numeric;
begin
  select remaining_quantity into rem from public.nearby_posts(12.9716, 77.5946, 10)
   where post_id = current_setting('test.need')::uuid;
  if rem = 6 then
    raise notice 'TEST 7 PASSED: nearby_posts shows 6 remaining';
  else
    raise exception 'TEST 7 FAILED: remaining = %', rem;
  end if;
end $$;

-- TEST 8: cannot pledge more than remains, or zero
do $$
declare blocked int := 0;
begin
  begin
    perform public.create_pledge(current_setting('test.need')::uuid, 7);
    raise exception 'TEST 8 FAILED: over-pledge accepted';
  exception when check_violation then blocked := blocked + 1;
  end;
  begin
    perform public.create_pledge(current_setting('test.need')::uuid, 0);
    raise exception 'TEST 8 FAILED: zero pledge accepted';
  exception when invalid_parameter_value then blocked := blocked + 1;
  end;
  raise notice 'TEST 8 PASSED: over-pledge and zero refused (% of 2)', blocked;
end $$;

-- TEST 9: cannot pledge to surplus, or to a need that isn't open (a draft)
do $$
declare blocked int := 0;
begin
  begin
    perform public.create_pledge(current_setting('test.surplus_a')::uuid, 1);
    raise exception 'TEST 9 FAILED: pledged to surplus';
  exception when check_violation then blocked := blocked + 1;
  end;
  begin
    perform public.create_pledge(current_setting('test.need2')::uuid, 1);
    raise exception 'TEST 9 FAILED: pledged to a draft';
  exception when object_not_in_prerequisite_state then blocked := blocked + 1;
  end;
  raise notice 'TEST 9 PASSED: surplus and drafts cannot be pledged to (% of 2)', blocked;
end $$;

-- TEST 10: users cannot write pledges or their history directly
do $$
declare blocked int := 0;
begin
  begin
    execute format('insert into public.pledges (need_post_id, receiving_institution_id, pledger_id, quantity, need_item, need_unit, receiving_institution_name, pledger_name) values (%L, %L, auth.uid(), 1, %L, %L, %L, %L)',
      current_setting('test.need'), current_setting('test.inst_a'), 'x', 'pieces', 'x', 'x');
    raise exception 'TEST 10 FAILED: direct insert';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    update public.pledges set status = 'confirmed' where id = current_setting('test.p1')::uuid;
    raise exception 'TEST 10 FAILED: direct update';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    execute format('insert into public.pledge_events (pledge_id, to_status) values (%L, %L)', current_setting('test.p1'), 'confirmed');
    raise exception 'TEST 10 FAILED: forged event';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  raise notice 'TEST 10 PASSED: pledges and events are function-only (% of 3 blocked)', blocked;
end $$;

-- ===============================================================
-- Wrong parties
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 11: a home cannot pledge to its own need
do $$
begin
  perform public.create_pledge(current_setting('test.need')::uuid, 1);
  raise exception 'TEST 11 FAILED: home pledged to itself';
exception when insufficient_privilege then
  raise notice 'TEST 11 PASSED: cannot pledge to own need (%)', sqlerrm;
end $$;

-- TEST 12: the receiving home cannot do the pledger's moves, nor confirm early
do $$
declare blocked int := 0;
begin
  begin
    perform public.transition_pledge(current_setting('test.p1')::uuid, 'start');
    raise exception 'TEST 12 FAILED: receiver started delivery';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    perform public.transition_pledge(current_setting('test.p1')::uuid, 'confirm');
    raise exception 'TEST 12 FAILED: confirmed before delivery';
  exception when object_not_in_prerequisite_state then blocked := blocked + 1;
  end;
  raise notice 'TEST 12 PASSED: receiver cannot start, cannot confirm early (% of 2)', blocked;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}', true);
set local role authenticated;

-- TEST 13: a stranger cannot see, move or get contact details for someone else's pledge
do $$
declare n int; blocked int := 0;
begin
  select count(*) into n from public.pledges;
  begin
    perform public.transition_pledge(current_setting('test.p1')::uuid, 'cancel');
    raise exception 'TEST 13 FAILED: stranger cancelled';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    perform * from public.get_pledge_contact(current_setting('test.p1')::uuid);
    raise exception 'TEST 13 FAILED: stranger got contact details';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  if n = 0 and blocked = 2 then
    raise notice 'TEST 13 PASSED: stranger sees nothing and can change nothing';
  else
    raise exception 'TEST 13 FAILED: sees % pledges, blocked %', n, blocked;
  end if;
end $$;

-- ===============================================================
-- Donor D walks the pledge through
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

-- TEST 14: the donor cannot confirm their own pledge, skip a step, or invent an action
do $$
declare blocked int := 0;
begin
  begin
    perform public.transition_pledge(current_setting('test.p1')::uuid, 'confirm');
    raise exception 'TEST 14 FAILED: donor confirmed own pledge';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    perform public.transition_pledge(current_setting('test.p1')::uuid, 'deliver');
    raise exception 'TEST 14 FAILED: skipped in_transit';
  exception when object_not_in_prerequisite_state then blocked := blocked + 1;
  end;
  begin
    perform public.transition_pledge(current_setting('test.p1')::uuid, 'teleport');
    raise exception 'TEST 14 FAILED: unknown action accepted';
  exception when invalid_parameter_value then blocked := blocked + 1;
  end;
  raise notice 'TEST 14 PASSED: self-confirm, skipping and made-up actions refused (% of 3)', blocked;
end $$;

-- TEST 15: start -> deliver works; cancelling after delivery is refused
do $$
declare s1 text; s2 text;
begin
  s1 := public.transition_pledge(current_setting('test.p1')::uuid, 'start');
  s2 := public.transition_pledge(current_setting('test.p1')::uuid, 'deliver');
  begin
    perform public.transition_pledge(current_setting('test.p1')::uuid, 'cancel');
    raise exception 'TEST 15 FAILED: cancelled after delivery';
  exception when object_not_in_prerequisite_state then null;
  end;
  if s1 = 'in_transit' and s2 = 'delivered' then
    raise notice 'TEST 15 PASSED: pledged -> in_transit -> delivered, no cancel after delivery';
  else
    raise exception 'TEST 15 FAILED: % then %', s1, s2;
  end if;
end $$;

-- TEST 16: the donor gets the delivery contact
do $$
declare r record;
begin
  select * into r from public.get_pledge_contact(current_setting('test.p1')::uuid);
  if r.contact_person = 'Mrs. Test Caretaker' and r.contact_phone = '+911234567890'
     and r.address = '1 Fake Street, Faketown' then
    raise notice 'TEST 16 PASSED: pledger sees name, phone and address for delivery';
  else
    raise exception 'TEST 16 FAILED: %', to_jsonb(r);
  end if;
end $$;

-- ===============================================================
-- Home A receives
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 17: a dispute needs a reason; then the home confirms; the need counts 4 delivered and stays open
do $$
declare s text; r record;
begin
  begin
    perform public.transition_pledge(current_setting('test.p1')::uuid, 'dispute', '  ');
    raise exception 'TEST 17 FAILED: dispute without a reason';
  exception when invalid_parameter_value then null;
  end;
  s := public.transition_pledge(current_setting('test.p1')::uuid, 'confirm');
  select status::text as status, fulfilled_quantity into r from public.posts where id = current_setting('test.need')::uuid;
  if s = 'confirmed' and r.fulfilled_quantity = 4 and r.status = 'open' then
    raise notice 'TEST 17 PASSED: confirmed; need shows 4 of 10 delivered and stays open';
  else
    raise exception 'TEST 17 FAILED: pledge %, post %, fulfilled %', s, r.status, r.fulfilled_quantity;
  end if;
end $$;

-- TEST 18: a second confirm (the "double click") is refused
do $$
begin
  perform public.transition_pledge(current_setting('test.p1')::uuid, 'confirm');
  raise exception 'TEST 18 FAILED: confirmed twice';
exception when object_not_in_prerequisite_state then
  raise notice 'TEST 18 PASSED: double confirm refused (%)', sqlerrm;
end $$;

-- TEST 19: the receiving home does not get contact details through the pledger's function
do $$
begin
  perform * from public.get_pledge_contact(current_setting('test.p1')::uuid);
  raise exception 'TEST 19 FAILED: receiver used get_pledge_contact';
exception when insufficient_privilege then
  raise notice 'TEST 19 PASSED: contact function is for the pledger only';
end $$;

-- TEST 20: the home sees the full history, in order
do $$
declare steps text;
begin
  select string_agg(to_status::text, ' > ' order by id) into steps
    from public.pledge_events where pledge_id = current_setting('test.p1')::uuid;
  if steps = 'pledged > in_transit > delivered > confirmed' then
    raise notice 'TEST 20 PASSED: history = %', steps;
  else
    raise exception 'TEST 20 FAILED: history = %', steps;
  end if;
end $$;

-- ===============================================================
-- Cancel path (donor D)
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

-- TEST 21: pledge the last 6, the need leaves Browse; cancel, contact is withdrawn, the 6 come back
do $$
declare v uuid; hidden int; rem numeric; contact_blocked boolean := false;
begin
  v := public.create_pledge(current_setting('test.need')::uuid, 6);
  select count(*) into hidden from public.nearby_posts(12.9716, 77.5946, 10)
   where post_id = current_setting('test.need')::uuid;
  perform public.transition_pledge(v, 'cancel');
  begin
    perform * from public.get_pledge_contact(v);
  exception when insufficient_privilege then contact_blocked := true;
  end;
  select remaining_quantity into rem from public.nearby_posts(12.9716, 77.5946, 10)
   where post_id = current_setting('test.need')::uuid;
  if hidden = 0 and contact_blocked and rem = 6 then
    raise notice 'TEST 21 PASSED: fully pledged need hidden; cancel frees 6 and withdraws contact';
  else
    raise exception 'TEST 21 FAILED: hidden rows = %, contact blocked = %, remaining = %', hidden, contact_blocked, rem;
  end if;
end $$;

-- ===============================================================
-- Home B gives from its own surplus
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 22: B cannot link someone else's surplus, but can link its own and deliver
do $$
declare v uuid;
begin
  begin
    perform public.create_pledge(current_setting('test.need')::uuid, 6, current_setting('test.surplus_a')::uuid);
    raise exception 'TEST 22 FAILED: linked another home''s surplus';
  exception when insufficient_privilege then null;
  end;
  v := public.create_pledge(current_setting('test.need')::uuid, 6, current_setting('test.surplus_b')::uuid);
  perform set_config('test.p3', v::text, true);
  perform public.transition_pledge(v, 'start');
  perform public.transition_pledge(v, 'deliver');
  raise notice 'TEST 22 PASSED: home-to-home pledge from own surplus, delivered';
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 23: A confirms; 10 of 10 delivered, so the need becomes matched
do $$
declare r record;
begin
  perform public.transition_pledge(current_setting('test.p3')::uuid, 'confirm');
  select status::text as status, fulfilled_quantity into r from public.posts where id = current_setting('test.need')::uuid;
  if r.status = 'matched' and r.fulfilled_quantity = 10 then
    raise notice 'TEST 23 PASSED: need fully met and marked matched';
  else
    raise exception 'TEST 23 FAILED: status %, fulfilled %', r.status, r.fulfilled_quantity;
  end if;
end $$;

-- A opens its notebook need for the dispute test
update public.posts set status = 'open' where id = current_setting('test.need2')::uuid;

-- ===============================================================
-- Dispute path
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

-- TEST 24: a matched need takes no more pledges; a new one goes to delivered
do $$
declare v uuid;
begin
  begin
    perform public.create_pledge(current_setting('test.need')::uuid, 1);
    raise exception 'TEST 24 FAILED: pledged to a matched need';
  exception when object_not_in_prerequisite_state then null;
  end;
  v := public.create_pledge(current_setting('test.need2')::uuid, 5);
  perform set_config('test.p4', v::text, true);
  perform public.transition_pledge(v, 'start');
  perform public.transition_pledge(v, 'deliver');
  raise notice 'TEST 24 PASSED: matched need closed to pledges; new pledge delivered';
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 25: the home disputes with a reason; a disputed pledge can't then be confirmed
do $$
declare s text; reason text; fulfilled numeric;
begin
  s := public.transition_pledge(current_setting('test.p4')::uuid, 'dispute', 'Two of the five sets were missing');
  begin
    perform public.transition_pledge(current_setting('test.p4')::uuid, 'confirm');
    raise exception 'TEST 25 FAILED: confirmed a disputed pledge';
  exception when object_not_in_prerequisite_state then null;
  end;
  select dispute_reason into reason from public.pledges where id = current_setting('test.p4')::uuid;
  select fulfilled_quantity into fulfilled from public.posts where id = current_setting('test.need2')::uuid;
  if s = 'disputed' and reason = 'Two of the five sets were missing' and fulfilled = 0 then
    raise notice 'TEST 25 PASSED: dispute stored with reason, not counted as delivered, cannot be confirmed';
  else
    raise exception 'TEST 25 FAILED: %, reason %, fulfilled %', s, reason, fulfilled;
  end if;
end $$;

-- ===============================================================
-- Admin overview
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
set local role authenticated;

-- TEST 26: admin sees all 4 pledges with their statuses
do $$
declare summary text;
begin
  select string_agg(status::text, ',' order by created_at, status::text) into summary
    from public.pledges where receiving_institution_id = current_setting('test.inst_a')::uuid;
  if summary is not null and (select count(*) from public.pledges
       where receiving_institution_id = current_setting('test.inst_a')::uuid) = 4
     and summary like '%confirmed%' and summary like '%cancelled%' and summary like '%disputed%' then
    raise notice 'TEST 26 PASSED: admin sees all 4 pledges (%)', summary;
  else
    raise exception 'TEST 26 FAILED: %', summary;
  end if;
end $$;

-- ===============================================================
-- Anonymous visitors
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

do $$
declare blocked int := 0;
begin
  begin perform count(*) from public.pledges;
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform count(*) from public.pledge_events;
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform public.create_pledge(gen_random_uuid(), 1);
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform public.transition_pledge(gen_random_uuid(), 'confirm');
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform public.approve_institution(gen_random_uuid(), 'x');
  exception when insufficient_privilege then blocked := blocked + 1; end;
  if blocked = 5 then
    raise notice 'FINAL CHECK PASSED: anonymous visitors cannot read pledges or call any pledge or admin function';
  else
    raise exception 'FINAL CHECK FAILED: anon got through % of 5', 5 - blocked;
  end if;
end $$;

rollback;
