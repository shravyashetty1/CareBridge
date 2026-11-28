-- supabase/tests/posts.sql
-- Tests for migration 006 (categories, posts, nearby_posts). LOCAL Supabase only. Rolled back at the end.
--
--   npx supabase db reset
--   Get-Content supabase/tests/posts.sql | docker exec -i supabase_db_CareBridge psql -U postgres -d postgres
--
-- Expected: TEST 1 .. TEST 22 PASSED, then FINAL CHECK PASSED.
-- People: A = verified orphanage, B = old-age home (pending, verified later), C = admin, D = donor only.

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'owner-a@example.test', '{}'::jsonb),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'owner-b@example.test', '{}'::jsonb),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'authenticated', 'authenticated', 'admin-c@example.test', '{}'::jsonb),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'authenticated', 'authenticated', 'donor-d@example.test', '{}'::jsonb);
insert into public.user_roles (user_id, role) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'admin');

-- A registers an orphanage
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.register_institution('Test Home A', 'orphanage', '1 Fake Street, Faketown', 12.9716, 77.5946, '+911234567890', 'Mrs. Test Caretaker');
  perform set_config('test.inst_a', v::text, true);
end $$;

-- B registers an old-age home about 1 km away
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;
do $$
declare v uuid;
begin
  v := public.register_institution('Test Home B', 'old_age_home', '9 Fake Road, Faketown', 12.98, 77.60, '+912222222222', 'Mr. Test Manager');
  perform set_config('test.inst_b', v::text, true);
end $$;

-- An admin verifies A (by hand, as postgres)
reset role;
update public.institutions set status = 'verified_docs' where id = current_setting('test.inst_a')::uuid;

-- ===============================================================
-- User A (verified orphanage)
-- ===============================================================
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

-- TEST 1: categories are readable, not writable
do $$
declare n int;
begin
  select count(*) into n from public.categories;
  begin
    insert into public.categories (slug, name) values ('weapons', 'Weapons');
    raise exception 'TEST 1 FAILED: user added a category';
  exception when insufficient_privilege then null;
  end;
  if n = 11 then
    raise notice 'TEST 1 PASSED: 11 categories readable, users cannot add any';
  else
    raise exception 'TEST 1 FAILED: % categories', n;
  end if;
end $$;

-- TEST 2: a verified home can publish perishable surplus with a future expiry
do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
  values (current_setting('test.inst_a')::uuid, 'surplus', 'rice_grains', 'Rice', 25, 'kg', 'medium', now() + interval '2 days', 'open')
  returning id into v;
  perform set_config('test.post_rice', v::text, true);
  raise notice 'TEST 2 PASSED: open surplus rice posted';
end $$;

-- TEST 3: perishable surplus without an expiry date is refused
do $$
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'surplus', 'cooked_food', 'Biryani', 10, 'kg', 'open');
  raise exception 'TEST 3 FAILED: food surplus with no expiry accepted';
exception when check_violation then
  raise notice 'TEST 3 PASSED: no expiry refused (%)', sqlerrm;
end $$;

-- TEST 4: perishable surplus that has already expired is refused
do $$
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, expires_at, status)
  values (current_setting('test.inst_a')::uuid, 'surplus', 'dairy', 'Milk', 5, 'litres', now() - interval '1 hour', 'open');
  raise exception 'TEST 4 FAILED: expired food accepted';
exception when check_violation then
  raise notice 'TEST 4 PASSED: past expiry refused (%)', sqlerrm;
end $$;

-- TEST 5: a need needs no expiry date (food need, and a clothes need)
do $$
declare v uuid;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'clothes', 'Winter sweaters', 40, 'pieces', 'urgent', 'open')
  returning id into v;
  perform set_config('test.post_clothes', v::text, true);
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'fruit_veg', 'Bananas', 6, 'kg', 'draft');
  raise notice 'TEST 5 PASSED: needs accepted without an expiry date';
end $$;

-- TEST 6: an orphanage cannot use an old-age-home-only category
do $$
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'mobility_aids', 'Walker', 1, 'pieces', 'open');
  raise exception 'TEST 6 FAILED: orphanage posted mobility aids';
exception when check_violation then
  raise notice 'TEST 6 PASSED: wrong category for this home refused (%)', sqlerrm;
end $$;

-- TEST 7: A cannot post for B's institution
do $$
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_b')::uuid, 'need', 'clothes', 'Shawls', 10, 'pieces', 'draft');
  raise exception 'TEST 7 FAILED: A posted for B';
exception when insufficient_privilege then
  raise notice 'TEST 7 PASSED: posting for another institution refused (%)', sqlerrm;
end $$;

-- TEST 8: a new post cannot start as matched (or expired)
do $$
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'clothes', 'Socks', 20, 'pairs', 'matched');
  raise exception 'TEST 8 FAILED: post created as matched';
exception when check_violation then
  raise notice 'TEST 8 PASSED: new post cannot start as matched (%)', sqlerrm;
end $$;

-- TEST 9: protected columns cannot be written
do $$
declare
  stmts text[] := array[
    format('insert into public.posts (institution_id, kind, category, item, quantity, unit, location) values (%L, ''need'', ''clothes'', ''Caps'', 5, ''pieces'', ''SRID=4326;POINT(0 0)'')', current_setting('test.inst_a')),
    format('update public.posts set institution_id = %L where id = %L', current_setting('test.inst_b'), current_setting('test.post_rice')),
    format('update public.posts set kind = ''need'' where id = %L', current_setting('test.post_rice')),
    format('update public.posts set category = ''clothes'' where id = %L', current_setting('test.post_rice')),
    format('update public.posts set location = ''SRID=4326;POINT(0 0)'' where id = %L', current_setting('test.post_rice'))
  ];
  s text;
  blocked int := 0;
begin
  foreach s in array stmts loop
    begin
      execute s;
      raise exception 'TEST 9 FAILED: allowed: %', s;
    exception when insufficient_privilege then
      blocked := blocked + 1;
    end;
  end loop;
  raise notice 'TEST 9 PASSED: location, institution, kind and category are locked (% of 5 blocked)', blocked;
end $$;

-- TEST 10: the exact location column is not readable
do $$
begin
  perform location from public.posts limit 1;
  raise exception 'TEST 10 FAILED: location column readable';
exception when insufficient_privilege then
  raise notice 'TEST 10 PASSED: location column hidden (%)', sqlerrm;
end $$;

-- TEST 11: an owner can close a post but cannot mark one as matched
do $$
declare v uuid; n int;
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'surplus', 'hygiene', 'Soap bars', 50, 'pieces', 'open')
  returning id into v;
  update public.posts set status = 'closed' where id = v;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'TEST 11 FAILED: owner could not close a post';
  end if;
  begin
    update public.posts set status = 'matched' where id = current_setting('test.post_rice')::uuid;
    raise exception 'TEST 11 FAILED: owner set a post to matched';
  exception when insufficient_privilege then null;
  end;
  raise notice 'TEST 11 PASSED: owner can close, cannot set matched';
end $$;

-- A keeps one draft that nobody else should see
insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
values (current_setting('test.inst_a')::uuid, 'surplus', 'toys_books', 'Story books', 30, 'pieces', 'draft');

-- ===============================================================
-- User B (old-age home, still pending)
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 12: a pending home cannot publish, but can save a draft
do $$
declare v uuid;
begin
  begin
    insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, status)
    values (current_setting('test.inst_b')::uuid, 'need', 'mobility_aids', 'Wheelchair', 2, 'pieces', 'urgent', 'open');
    raise exception 'TEST 12 FAILED: pending home published a post';
  exception when insufficient_privilege then null;
  end;
  insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, status)
  values (current_setting('test.inst_b')::uuid, 'need', 'mobility_aids', 'Wheelchair', 2, 'pieces', 'urgent', 'draft')
  returning id into v;
  perform set_config('test.post_wheelchair', v::text, true);
  raise notice 'TEST 12 PASSED: pending home can only save drafts';
end $$;

-- TEST 13: a pending home cannot turn its draft into an open post
do $$
begin
  update public.posts set status = 'open' where id = current_setting('test.post_wheelchair')::uuid;
  raise exception 'TEST 13 FAILED: pending home opened a draft';
exception when insufficient_privilege then
  raise notice 'TEST 13 PASSED: draft cannot go live while pending (%)', sqlerrm;
end $$;

-- ===============================================================
-- User D (donor, no institution)
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

-- TEST 14: a donor sees A's two open posts, not A's draft, closed post, or B's draft
do $$
declare a_seen int; b_seen int; drafts int;
begin
  select count(*) into a_seen from public.posts where institution_id = current_setting('test.inst_a')::uuid;
  select count(*) into b_seen from public.posts where institution_id = current_setting('test.inst_b')::uuid;
  select count(*) into drafts from public.posts where status <> 'open';
  if a_seen = 2 and b_seen = 0 and drafts = 0 then
    raise notice 'TEST 14 PASSED: donor sees only open posts of verified homes';
  else
    raise exception 'TEST 14 FAILED: A posts = %, B posts = %, non-open = %', a_seen, b_seen, drafts;
  end if;
end $$;

-- TEST 15: a donor cannot create a post
do $$
begin
  insert into public.posts (institution_id, kind, category, item, quantity, unit, status)
  values (current_setting('test.inst_a')::uuid, 'need', 'clothes', 'Fake need', 1, 'pieces', 'draft');
  raise exception 'TEST 15 FAILED: donor created a post';
exception when insufficient_privilege then
  raise notice 'TEST 15 PASSED: donor cannot post (%)', sqlerrm;
end $$;

-- TEST 16: a donor cannot edit someone else's post
do $$
declare n int;
begin
  update public.posts set quantity = 1 where id = current_setting('test.post_rice')::uuid;
  get diagnostics n = row_count;
  if n = 0 then
    raise notice 'TEST 16 PASSED: donor cannot edit posts';
  else
    raise exception 'TEST 16 FAILED: donor changed % rows', n;
  end if;
end $$;

-- TEST 17: nearby_posts returns A's open posts, nearest first, with no phone, address or location
do $$
declare r record; n int := 0; bad int := 0; first_inst uuid;
begin
  for r in select * from public.nearby_posts(12.9716, 77.5946, 10) loop
    n := n + 1;
    if n = 1 then first_inst := r.institution_id; end if;
    if to_jsonb(r) ?| array['contact_phone', 'contact_person', 'address', 'location', 'owner_id'] then
      bad := bad + 1;
    end if;
  end loop;
  if n = 2 and bad = 0 and first_inst = current_setting('test.inst_a')::uuid then
    raise notice 'TEST 17 PASSED: 2 nearby posts, no private fields';
  else
    raise exception 'TEST 17 FAILED: rows = %, rows with private fields = %', n, bad;
  end if;
end $$;

-- ===============================================================
-- B gets verified and publishes the wheelchair need
-- ===============================================================
reset role;
update public.institutions set status = 'verified_docs' where id = current_setting('test.inst_b')::uuid;

select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

-- TEST 18: once verified, B can open its draft
do $$
declare n int;
begin
  update public.posts set status = 'open' where id = current_setting('test.post_wheelchair')::uuid;
  get diagnostics n = row_count;
  if n = 1 then
    raise notice 'TEST 18 PASSED: verified home can publish its draft';
  else
    raise exception 'TEST 18 FAILED: rows updated = %', n;
  end if;
end $$;

-- ===============================================================
-- Back to donor D: search
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

-- TEST 19: nearest first: A's posts (0 km) before B's (about 1 km)
do $$
declare r record; n int := 0; prev numeric := -1; ordered boolean := true; b_km numeric;
begin
  for r in select * from public.nearby_posts(12.9716, 77.5946, 10) loop
    n := n + 1;
    if r.distance_km < prev then ordered := false; end if;
    prev := r.distance_km;
    if r.institution_id = current_setting('test.inst_b')::uuid then b_km := r.distance_km; end if;
  end loop;
  if n = 3 and ordered and b_km between 0.5 and 2.0 then
    raise notice 'TEST 19 PASSED: 3 posts nearest first, B is % km away', b_km;
  else
    raise exception 'TEST 19 FAILED: rows = %, ordered = %, B distance = %', n, ordered, b_km;
  end if;
end $$;

-- TEST 20: filters work: radius, kind, and parent category (food includes rice)
do $$
declare in_half_km int; needs int; food int;
begin
  select count(*) into in_half_km from public.nearby_posts(12.9716, 77.5946, 0.5);
  select count(*) into needs from public.nearby_posts(12.9716, 77.5946, 10, 'need');
  select count(*) into food from public.nearby_posts(12.9716, 77.5946, 10, null, 'food');
  if in_half_km = 2 and needs = 2 and food = 1 then
    raise notice 'TEST 20 PASSED: radius, kind and category filters work';
  else
    raise exception 'TEST 20 FAILED: within 0.5 km = %, needs = %, food = %', in_half_km, needs, food;
  end if;
end $$;

-- TEST 21: silly radius is refused
do $$
begin
  perform * from public.nearby_posts(12.9716, 77.5946, 500);
  raise exception 'TEST 21 FAILED: 500 km radius accepted';
exception when invalid_parameter_value then
  raise notice 'TEST 21 PASSED: radius over 100 km refused (%)', sqlerrm;
end $$;

-- ===============================================================
-- Admin C, then checks as postgres
-- ===============================================================
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
set local role authenticated;

-- TEST 22: admin sees drafts too; and (as postgres) the post's location was copied from its home
do $$
declare drafts int;
begin
  select count(*) into drafts from public.posts
   where institution_id = current_setting('test.inst_a')::uuid and status = 'draft';
  if drafts <> 2 then
    raise exception 'TEST 22 FAILED: admin sees % of A''s 2 drafts', drafts;
  end if;
end $$;

reset role;

do $$
declare same boolean;
begin
  select extensions.st_astext(p.location) = extensions.st_astext(i.location) into same
  from public.posts p join public.institutions i on i.id = p.institution_id
  where p.id = current_setting('test.post_rice')::uuid;
  if same then
    raise notice 'TEST 22 PASSED: admin sees all drafts, and post location equals the home''s location';
  else
    raise exception 'TEST 22 FAILED: post location differs from the institution''s';
  end if;
end $$;

-- ===============================================================
-- Anonymous visitors
-- ===============================================================
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

do $$
declare blocked int := 0;
begin
  begin
    perform count(*) from public.posts;
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  begin
    perform * from public.nearby_posts(12.9716, 77.5946, 10);
  exception when insufficient_privilege then blocked := blocked + 1;
  end;
  if blocked = 2 then
    raise notice 'FINAL CHECK PASSED: anonymous visitors cannot read posts or search';
  else
    raise exception 'FINAL CHECK FAILED: anon got through % of 2 checks', 2 - blocked;
  end if;
end $$;

rollback;
