-- supabase/tests/matching.sql
-- Tests for migrations 008 and 009 (skills, matches, engine functions, requests, accept/decline, given_quantity, review fixes).
-- LOCAL Supabase only. Rolled back at the end.
--
--   npx supabase db reset
--   Get-Content supabase/tests/matching.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 19 PASSED, then FINAL CHECK PASSED.
-- People: A = orphanage with needs, B = old-age home with surplus, C = admin,
--         D = donor, E = a home that gets suspended.

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'owner-b@example.test', '{}'::jsonb),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'authenticated', 'authenticated', 'admin-c@example.test', '{}'::jsonb),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'authenticated', 'authenticated', 'donor-d@example.test', '{}'::jsonb),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'authenticated', 'authenticated', 'owner-e@example.test', '{}'::jsonb);
insert into public.user_roles (user_id, role) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'admin');

-- Three homes register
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
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  perform set_config('test.inst_e', public.register_institution('Test Home E', 'orphanage', '3 Fake Avenue, Faketown', 12.99, 77.61, '+915555555555', 'Ms. Test Warden')::text, true);
end $$;

-- Admin approves all three
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
set local role authenticated;
select public.approve_institution(current_setting('test.inst_a')::uuid, 'Docs checked');
select public.approve_institution(current_setting('test.inst_b')::uuid, 'Docs checked');
select public.approve_institution(current_setting('test.inst_e')::uuid, 'Docs checked');

-- B posts surplus (and one need of its own)
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
  values (current_setting('test.inst_b')::uuid, 'surplus', 'rice_grains', 'Rice', 25, 'kg', 'medium', now() + interval '2 days', 'open')
  returning id into v;
  perform set_config('test.s_rice', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_b')::uuid, 'surplus', 'clothes', 'Old sweaters', 20, 'pieces', 'open')
  returning id into v;
  perform set_config('test.s_clothes', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_b')::uuid, 'need', 'clothes', 'Shawls', 5, 'pieces', 'open')
  returning id into v;
  perform set_config('test.n_b_clothes', v::text, true);
end $$;

-- E posts surplus
reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_e')::uuid, 'surplus', 'clothes', 'Blankets', 5, 'pieces', 'open')
  returning id into v;
  perform set_config('test.s_e', v::text, true);
end $$;

-- ===============================================================
-- Home A: needs, skills
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'rice_grains', 'Rice', 10, 'kg', 'urgent', 'open')
  returning id into v;
  perform set_config('test.n_rice', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'clothes', 'Winter sweaters', 50, 'pieces', 'open')
  returning id into v;
  perform set_config('test.n_clothes', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'cooked_food', 'Lunch packets', 30, 'packets', 'open')
  returning id into v;
  perform set_config('test.n_cooked', v::text, true);

  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'hygiene', 'Toothpaste', 12, 'pieces', 'draft')
  returning id into v;
  perform set_config('test.n_draft', v::text, true);
end $$;

-- TEST 1: skills and teaching works with sessions and hours; other units are still checked
do $$
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'skills_teaching', 'Spoken English', 8, 'sessions', 'open');
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'skills_teaching', 'Computer basics', 10, 'hours', 'draft');
  begin
    insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
    values (current_setting('test.inst_a')::uuid, 'need', 'clothes', 'Caps', 5, 'bags', 'draft');
    raise exception 'TEST 1 FAILED: unit "bags" accepted';
  exception when check_violation then null;
  end;
  raise notice 'TEST 1 PASSED: skills posts with sessions/hours work; unknown units still refused';
end $$;

-- TEST 2: app users cannot use the engine functions or write matches
do $$
declare blocked int := 0;
begin
  begin perform * from public.matching_input();
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform public.save_matches('[]'::jsonb);
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin
    execute format('insert into public.matches (surplus_post_id, need_post_id, surplus_institution_id, need_institution_id, source) values (%L, %L, %L, %L, %L)',
      current_setting('test.s_rice'), current_setting('test.n_rice'), current_setting('test.inst_b'), current_setting('test.inst_a'), 'engine');
  exception when insufficient_privilege then blocked := blocked + 1; end;
  if blocked = 3 then
    raise notice 'TEST 2 PASSED: matching_input, save_matches and direct inserts blocked for app users';
  else
    raise exception 'TEST 2 FAILED: only % of 3 blocked', blocked;
  end if;
end $$;

-- ===============================================================
-- The matching engine (service role)
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

-- TEST 3: matching_input gives open posts with coordinates and remaining amounts; no drafts
do $$
declare r record; drafts int;
begin
  select * into r from public.matching_input() where post_id = current_setting('test.s_rice')::uuid;
  select count(*) into drafts from public.matching_input() where post_id = current_setting('test.n_draft')::uuid;
  if r.remaining = 25 and r.parent_category = 'food' and r.perishable
     and r.lat between 12.97 and 12.99 and r.lng between 77.59 and 77.61 and drafts = 0 then
    raise notice 'TEST 3 PASSED: engine input has location, family and remaining; drafts excluded';
  else
    raise exception 'TEST 3 FAILED: %, drafts = %', to_jsonb(r), drafts;
  end if;
end $$;

-- TEST 4: save_matches stores the valid new pair and skips duplicates and invalid pairs
do $$
declare n int;
begin
  n := public.save_matches(jsonb_build_array(
    jsonb_build_object('surplus_post_id', current_setting('test.s_rice'), 'need_post_id', current_setting('test.n_rice'),
                       'score', 92, 'reason', 'Rice expiring in 2 days; Test Home A is 1.1 km away and needs rice (urgent)'),
    jsonb_build_object('surplus_post_id', current_setting('test.s_rice'), 'need_post_id', current_setting('test.n_rice'),
                       'score', 92, 'reason', 'duplicate'),
    jsonb_build_object('surplus_post_id', current_setting('test.s_rice'), 'need_post_id', current_setting('test.n_clothes'),
                       'score', 50, 'reason', 'rice is not clothes'),
    jsonb_build_object('surplus_post_id', current_setting('test.n_rice'), 'need_post_id', current_setting('test.s_rice'),
                       'score', 50, 'reason', 'kinds swapped')
  ));
  if n = 1 then
    raise notice 'TEST 4 PASSED: 1 match saved, duplicate and 2 invalid pairs skipped';
  else
    raise exception 'TEST 4 FAILED: % saved', n;
  end if;
end $$;

reset role;
do $$ begin
  perform set_config('test.m_rice', (select id from public.matches
    where surplus_post_id = current_setting('test.s_rice')::uuid and need_post_id = current_setting('test.n_rice')::uuid)::text, true);
end $$;

-- ===============================================================
-- Who can see the match
-- ===============================================================
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 5: both homes see it (B as giver, with A's name and distance); others don't
do $$
declare r record; b_sees int;
begin
  select count(*) into b_sees from public.matches;
  select * into r from public.my_matches() where match_id = current_setting('test.m_rice')::uuid;
  if b_sees = 1 and r.my_side = 'giver' and r.other_institution_name = 'Test Home A'
     and r.need_remaining = 10 and r.distance_km between 0.5 and 2.0 then
    perform set_config('test.t5_b', 'ok', true);
  else
    raise exception 'TEST 5 FAILED (B): sees %, %', b_sees, to_jsonb(r);
  end if;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
declare side text;
begin
  select my_side into side from public.my_matches() where match_id = current_setting('test.m_rice')::uuid;
  if side <> 'receiver' or side is null then
    raise exception 'TEST 5 FAILED (A): side = %', side;
  end if;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}', true);
set local role authenticated;
do $$
declare e_sees int; e_my int;
begin
  select count(*) into e_sees from public.matches;
  select count(*) into e_my from public.my_matches();
  if e_sees <> 0 or e_my <> 0 then
    raise exception 'TEST 5 FAILED (E): sees % / %', e_sees, e_my;
  end if;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;
do $$
declare d_sees int;
begin
  select count(*) into d_sees from public.matches;
  if d_sees = 0 then
    raise notice 'TEST 5 PASSED: giver and receiver see the match; another home and a donor see nothing';
  else
    raise exception 'TEST 5 FAILED (D): sees %', d_sees;
  end if;
end $$;

-- TEST 6: nobody but the surplus home can accept (donor here; receiver and other home below)
do $$
begin
  perform public.accept_match(current_setting('test.m_rice')::uuid, 5);
  raise exception 'TEST 6 FAILED: donor accepted';
exception when insufficient_privilege then null;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform public.accept_match(current_setting('test.m_rice')::uuid, 5);
  raise exception 'TEST 6 FAILED: the receiving home accepted its own match';
exception when insufficient_privilege then null;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform public.accept_match(current_setting('test.m_rice')::uuid, 5);
  raise exception 'TEST 6 FAILED: another home accepted';
exception when insufficient_privilege then
  raise notice 'TEST 6 PASSED: donor, receiver and other homes cannot accept';
end $$;

-- ===============================================================
-- B accepts the engine's rice match
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 7: B can't give more than A still needs; giving 10 creates a linked pledge; a second accept is refused
do $$
declare v uuid; r record;
begin
  begin
    perform public.accept_match(current_setting('test.m_rice')::uuid, 11);
    raise exception 'TEST 7 FAILED: accepted 11 kg for a 10 kg need';
  exception when check_violation then null;
  end;
  v := public.accept_match(current_setting('test.m_rice')::uuid, 10);
  perform set_config('test.p_rice', v::text, true);
  select status::text as status, pledge_id into r from public.matches where id = current_setting('test.m_rice')::uuid;
  begin
    perform public.accept_match(current_setting('test.m_rice')::uuid, 1);
    raise exception 'TEST 7 FAILED: accepted twice';
  exception when object_not_in_prerequisite_state then null;
  end;
  if r.status = 'accepted' and r.pledge_id = v
     and (select surplus_post_id from public.pledges where id = v) = current_setting('test.s_rice')::uuid then
    raise notice 'TEST 7 PASSED: over-giving refused; accept creates a pledge linked to the surplus; no double accept';
  else
    raise exception 'TEST 7 FAILED: %', to_jsonb(r);
  end if;
end $$;

do $$ begin
  perform public.transition_pledge(current_setting('test.p_rice')::uuid, 'start');
  perform public.transition_pledge(current_setting('test.p_rice')::uuid, 'deliver');
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 8: A confirms: the need is met, the surplus counts 10 kg given, and Browse shows 15 kg left
do $$ begin
  perform public.transition_pledge(current_setting('test.p_rice')::uuid, 'confirm');
end $$;

do $$
declare n_status text; s_given numeric; s_status text; s_left numeric;
begin
  select status::text into n_status from public.posts where id = current_setting('test.n_rice')::uuid;
  -- B's rice surplus is still open, so A can read it (including given_quantity)
  select given_quantity, status::text into s_given, s_status from public.posts where id = current_setting('test.s_rice')::uuid;
  select remaining_quantity into s_left from public.nearby_posts(12.9716, 77.5946, 10)
   where post_id = current_setting('test.s_rice')::uuid;
  if n_status = 'matched' and s_given = 10 and s_status = 'open' and s_left = 15 then
    raise notice 'TEST 8 PASSED: need matched; surplus given 10 of 25, 15 left in Browse';
  else
    raise exception 'TEST 8 FAILED: need %, given %, surplus %, left %', n_status, s_given, s_status, s_left;
  end if;
end $$;

-- ===============================================================
-- "Request this"
-- ===============================================================

-- TEST 9: A requests B's sweaters for its sweater need; asking again returns the same match
do $$
declare m1 uuid; m2 uuid;
begin
  m1 := public.request_surplus(current_setting('test.s_clothes')::uuid, current_setting('test.n_clothes')::uuid);
  m2 := public.request_surplus(current_setting('test.s_clothes')::uuid, current_setting('test.n_clothes')::uuid);
  perform set_config('test.m_clothes', m1::text, true);
  if m1 = m2 and (select source::text from public.matches where id = m1) = 'request' then
    raise notice 'TEST 9 PASSED: request created once, repeat returns the same match';
  else
    raise exception 'TEST 9 FAILED: % vs %', m1, m2;
  end if;
end $$;

-- TEST 10: wrong requests are refused: different kind of item, someone else's need, a need used as surplus
do $$
declare blocked int := 0;
begin
  begin
    perform public.request_surplus(current_setting('test.s_rice')::uuid, current_setting('test.n_clothes')::uuid);
    raise exception 'TEST 10 FAILED: rice requested for a clothes need';
  exception when check_violation then blocked := blocked + 1;
  end;
  begin
    perform public.request_surplus(current_setting('test.s_clothes')::uuid, current_setting('test.n_b_clothes')::uuid);
    raise exception 'TEST 10 FAILED: requested using another home''s need';
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    perform public.request_surplus(current_setting('test.n_b_clothes')::uuid, current_setting('test.n_clothes')::uuid);
    raise exception 'TEST 10 FAILED: requested a need as if it were surplus';
  exception when check_violation then blocked := blocked + 1;
  end;
  raise notice 'TEST 10 PASSED: mismatched, borrowed-need and not-surplus requests refused (% of 3)', blocked;
end $$;

-- TEST 11: same parent category is allowed (rice surplus for a cooked-food need), and the receiver can't decline
do $$
declare m uuid;
begin
  m := public.request_surplus(current_setting('test.s_rice')::uuid, current_setting('test.n_cooked')::uuid);
  perform set_config('test.m_cooked', m::text, true);
  begin
    perform public.decline_match(m);
    raise exception 'TEST 11 FAILED: the requesting home declined';
  exception when insufficient_privilege then null;
  end;
  raise notice 'TEST 11 PASSED: food-family request allowed; only the surplus home decides';
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 12: B cannot request its own surplus
do $$
begin
  perform public.request_surplus(current_setting('test.s_rice')::uuid, current_setting('test.n_b_clothes')::uuid);
  raise exception 'TEST 12 FAILED: home requested its own surplus';
exception when insufficient_privilege then
  raise notice 'TEST 12 PASSED: own surplus cannot be requested (%)', sqlerrm;
end $$;

-- TEST 13: B declines the cooked-food request; asking again is refused
do $$ begin
  perform public.decline_match(current_setting('test.m_cooked')::uuid);
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform public.request_surplus(current_setting('test.s_rice')::uuid, current_setting('test.n_cooked')::uuid);
  raise exception 'TEST 13 FAILED: re-requested after decline';
exception when object_not_in_prerequisite_state then
  raise notice 'TEST 13 PASSED: declined request cannot be repeated';
end $$;

-- ===============================================================
-- B gives all its sweaters
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 14: can't give 30 when only 20 exist; giving 20 and confirming marks the surplus matched
do $$
declare v uuid;
begin
  begin
    perform public.accept_match(current_setting('test.m_clothes')::uuid, 30);
    raise exception 'TEST 14 FAILED: gave 30 of 20';
  exception when check_violation then null;
  end;
  v := public.accept_match(current_setting('test.m_clothes')::uuid, 20);
  perform set_config('test.p_clothes', v::text, true);
  perform public.transition_pledge(v, 'start');
  perform public.transition_pledge(v, 'deliver');
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  perform public.transition_pledge(current_setting('test.p_clothes')::uuid, 'confirm');
end $$;

-- check as postgres: the matched surplus is no longer visible to A
reset role;
do $$
declare n_status text; n_filled numeric; s_status text; s_given numeric;
begin
  select status::text, fulfilled_quantity into n_status, n_filled from public.posts where id = current_setting('test.n_clothes')::uuid;
  select status::text, given_quantity into s_status, s_given from public.posts where id = current_setting('test.s_clothes')::uuid;
  if s_status = 'matched' and s_given = 20 and n_status = 'open' and n_filled = 20 then
    raise notice 'TEST 14 PASSED: surplus fully given and matched; need has 20 of 50 and stays open';
  else
    raise exception 'TEST 14 FAILED: surplus % (%), need % (%)', s_status, s_given, n_status, n_filled;
  end if;
end $$;

-- ===============================================================
-- Suspended homes and donors
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
set local role authenticated;
select public.reject_institution(current_setting('test.inst_e')::uuid, 'Registration could not be verified');

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 15: surplus from a suspended home cannot be requested
do $$
begin
  perform public.request_surplus(current_setting('test.s_e')::uuid, current_setting('test.n_clothes')::uuid);
  raise exception 'TEST 15 FAILED: requested from a suspended home';
exception when object_not_in_prerequisite_state then
  raise notice 'TEST 15 PASSED: suspended home''s surplus is unavailable';
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

-- TEST 16: a donor (no home) cannot request surplus
do $$
begin
  perform public.request_surplus(current_setting('test.s_rice')::uuid, current_setting('test.n_rice')::uuid);
  raise exception 'TEST 16 FAILED: donor requested surplus';
exception when insufficient_privilege then
  raise notice 'TEST 16 PASSED: only registered homes can request surplus';
end $$;

-- ===============================================================
-- Fixes from the attack review
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 17: calling create_pledge directly can't over-give surplus or link the wrong kind of item
do $$
declare blocked int := 0;
begin
  begin
    perform public.create_pledge(current_setting('test.n_cooked')::uuid, 16, current_setting('test.s_rice')::uuid);
    raise exception 'TEST 17 FAILED: gave 16 kg from a surplus with 15 kg left';
  exception when check_violation then blocked := blocked + 1;
  end;
  begin
    perform public.create_pledge(current_setting('test.n_clothes')::uuid, 1, current_setting('test.s_rice')::uuid);
    raise exception 'TEST 17 FAILED: rice surplus linked to a clothes need';
  exception when check_violation then blocked := blocked + 1;
  end;
  raise notice 'TEST 17 PASSED: direct pledges respect surplus left and item kind (% of 2)', blocked;
end $$;

-- A posts an apples need and requests B's rice for it (both food)
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'fruit_veg', 'Apples', 5, 'kg', 'open')
  returning id into v;
  perform set_config('test.m_apples', public.request_surplus(current_setting('test.s_rice')::uuid, v)::text, true);
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 18: cancelling the pledge from an accepted match puts the match back to suggested
do $$
declare v uuid; r record; again uuid;
begin
  v := public.accept_match(current_setting('test.m_apples')::uuid, 5);
  perform public.transition_pledge(v, 'cancel');
  select status::text as status, pledge_id into r from public.matches where id = current_setting('test.m_apples')::uuid;
  again := public.accept_match(current_setting('test.m_apples')::uuid, 5);
  if r.status = 'suggested' and r.pledge_id is null and again is not null then
    raise notice 'TEST 18 PASSED: cancel re-opens the match, and it can be accepted again';
  else
    raise exception 'TEST 18 FAILED: after cancel %', to_jsonb(r);
  end if;
end $$;

-- B posts 18 small surplus items for the spam test
do $$
begin
  for i in 1..18 loop
    insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
    values (current_setting('test.inst_b')::uuid, 'surplus', 'clothes', 'Bulk shirt ' || i, 1, 'pieces', 'open');
  end loop;
end $$;

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 19: at most 20 new requests a day (A already sent 3, so 17 more work and the next is refused)
do $$
declare r record; ok int := 0; refused boolean := false;
begin
  for r in select id from public.posts
            where institution_id = current_setting('test.inst_b')::uuid
              and kind = 'surplus' and item like 'Bulk shirt %' loop
    begin
      perform public.request_surplus(r.id, current_setting('test.n_clothes')::uuid);
      ok := ok + 1;
    exception when program_limit_exceeded then
      refused := true;
    end;
  end loop;
  if ok = 17 and refused then
    raise notice 'TEST 19 PASSED: daily request limit of 20 enforced';
  else
    raise exception 'TEST 19 FAILED: % accepted, refused = %', ok, refused;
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
  begin perform count(*) from public.matches;
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform * from public.my_matches();
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform public.request_surplus(gen_random_uuid(), gen_random_uuid());
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform public.accept_match(gen_random_uuid(), 1);
  exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform * from public.matching_input();
  exception when insufficient_privilege then blocked := blocked + 1; end;
  if blocked = 5 then
    raise notice 'FINAL CHECK PASSED: anonymous visitors cannot read or touch matches';
  else
    raise exception 'FINAL CHECK FAILED: anon got through % of 5', 5 - blocked;
  end if;
end $$;

rollback;
