-- 008_matching.sql
-- CareBridge migration 008: surplus matching (engine suggestions and
-- "Request this"), accepting a match into a pledge, surplus given_quantity,
-- and the Skills and teaching category. Depends on 001-007.
--
-- How surplus moves between homes:
--   * The matching engine (an Edge Function using the service role) reads
--     matching_input() and writes suggestions with save_matches().
--   * Or a home with an open need taps "Request this" on another home's
--     surplus: request_surplus().
--   * Either way the SURPLUS home decides: accept_match() turns the match into
--     a normal pledge (007's state machine), or decline_match().
--   * When that pledge is confirmed, the surplus's given_quantity goes up, and
--     the surplus becomes 'matched' once all of it is given.

-- ===============================================================
-- 1. Skills and teaching
-- ===============================================================
insert into public.categories (slug, name, parent_slug, perishable, applies_to, sort_order)
values ('skills_teaching', 'Skills and teaching', null, false, 'both', 12);

alter table public.posts drop constraint posts_unit_check;
alter table public.posts add constraint posts_unit_check
  check (unit in ('kg', 'litres', 'pieces', 'packets', 'pairs', 'sets', 'boxes', 'sessions', 'hours'));

-- ===============================================================
-- 2. posts.given_quantity (surplus side, mirrors fulfilled_quantity)
-- ===============================================================
alter table public.posts
  add column given_quantity numeric not null default 0 check (given_quantity >= 0);

grant select (given_quantity) on public.posts to authenticated;   -- readable, never writable by users

-- ===============================================================
-- 3. Helpers: what is still needed / still available
--    (internal: called only from the security definer functions below)
-- ===============================================================
create function public.need_remaining(p_post_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select p.quantity - coalesce((
           select sum(pl.quantity) from public.pledges pl
            where pl.need_post_id = p.id and pl.status <> 'cancelled'), 0)
    from public.posts p
   where p.id = p_post_id;
$$;

create function public.surplus_available(p_post_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select p.quantity - coalesce((
           select sum(pl.quantity) from public.pledges pl
            where pl.surplus_post_id = p.id and pl.status <> 'cancelled'), 0)
    from public.posts p
   where p.id = p_post_id;
$$;

revoke all on function public.need_remaining(uuid)    from public, anon, authenticated;
revoke all on function public.surplus_available(uuid) from public, anon, authenticated;

-- ===============================================================
-- 4. matches
-- ===============================================================
create type public.match_source as enum ('engine', 'request');
create type public.match_status as enum ('suggested', 'accepted', 'declined');

create table public.matches (
  id                     uuid primary key default gen_random_uuid(),
  surplus_post_id        uuid not null references public.posts (id) on delete cascade,
  need_post_id           uuid not null references public.posts (id) on delete cascade,
  surplus_institution_id uuid not null references public.institutions (id) on delete cascade,
  need_institution_id    uuid not null references public.institutions (id) on delete cascade,
  score                  numeric check (score between 0 and 100),   -- null for a request
  reason                 text check (char_length(reason) <= 300),
  source                 public.match_source not null,
  status                 public.match_status not null default 'suggested',
  requested_by           uuid references auth.users (id) on delete set null,
  pledge_id              uuid references public.pledges (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (surplus_post_id, need_post_id),
  check (surplus_institution_id <> need_institution_id)
);

create index matches_surplus_inst_idx on public.matches (surplus_institution_id, status);
create index matches_need_inst_idx    on public.matches (need_institution_id, status);

alter table public.matches enable row level security;

revoke all on public.matches from anon, authenticated;
grant select on public.matches to authenticated;
-- No writes: only save_matches (service role), request_surplus, accept_match, decline_match.

create policy "matches: the two homes or admin read"
  on public.matches
  for select
  to authenticated
  using (
    surplus_institution_id = (select public.my_institution_id())
    or need_institution_id = (select public.my_institution_id())
    or (select public.is_admin())
  );

-- ===============================================================
-- 5. For the matching engine (service role only)
-- ===============================================================
create function public.matching_input()
returns table (
  post_id         uuid,
  institution_id  uuid,
  kind            public.post_kind,
  category        text,
  parent_category text,
  perishable      boolean,
  item            text,
  unit            text,
  quantity        numeric,
  remaining       numeric,
  urgency         public.post_urgency,
  expires_at      timestamptz,
  lat             double precision,
  lng             double precision,
  created_at      timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (
    select
      p.id,
      p.institution_id,
      p.kind,
      p.category,
      coalesce(c.parent_slug, c.slug),
      c.perishable,
      p.item,
      p.unit,
      p.quantity,
      case when p.kind = 'need' then public.need_remaining(p.id)
           else public.surplus_available(p.id) end,
      p.urgency,
      p.expires_at,
      extensions.st_y(p.location::extensions.geometry),
      extensions.st_x(p.location::extensions.geometry),
      p.created_at
    from public.posts p
    join public.institutions i on i.id = p.institution_id
    join public.categories c   on c.slug = p.category
    where p.status = 'open'
      and i.status in ('verified_docs', 'verified_visited', 'trusted')
      and (p.expires_at is null or p.expires_at > now())
  ) x (post_id, institution_id, kind, category, parent_category, perishable, item, unit,
       quantity, remaining, urgency, expires_at, lat, lng, created_at)
  where x.remaining > 0;
$$;

-- p_matches: [{"surplus_post_id": "...", "need_post_id": "...", "score": 87.5, "reason": "..."}, ...]
-- Invalid pairs and pairs that already exist are skipped. Returns how many were saved.
create function public.save_matches(p_matches jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item  jsonb;
  v_s     record;
  v_n     record;
  v_saved int := 0;
  v_rows  int;
begin
  if jsonb_typeof(p_matches) <> 'array' then
    raise exception 'Expected a JSON array of matches' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_matches) loop
    select p.id, p.institution_id, p.kind, p.status, coalesce(c.parent_slug, c.slug) as family
      into v_s
      from public.posts p join public.categories c on c.slug = p.category
     where p.id = (v_item ->> 'surplus_post_id')::uuid;
    continue when not found;

    select p.id, p.institution_id, p.kind, p.status, coalesce(c.parent_slug, c.slug) as family
      into v_n
      from public.posts p join public.categories c on c.slug = p.category
     where p.id = (v_item ->> 'need_post_id')::uuid;
    continue when not found;

    continue when v_s.kind <> 'surplus' or v_n.kind <> 'need';
    continue when v_s.status <> 'open' or v_n.status <> 'open';
    continue when v_s.institution_id = v_n.institution_id;
    continue when v_s.family <> v_n.family;

    insert into public.matches
      (surplus_post_id, need_post_id, surplus_institution_id, need_institution_id, score, reason, source)
    values
      (v_s.id, v_n.id, v_s.institution_id, v_n.institution_id,
       least(greatest((v_item ->> 'score')::numeric, 0), 100),
       left(v_item ->> 'reason', 300),
       'engine')
    on conflict (surplus_post_id, need_post_id) do nothing;

    get diagnostics v_rows = row_count;
    v_saved := v_saved + v_rows;
  end loop;

  return v_saved;
end;
$$;

revoke all on function public.matching_input()    from public, anon, authenticated;
revoke all on function public.save_matches(jsonb) from public, anon, authenticated;
grant execute on function public.matching_input()    to service_role;
grant execute on function public.save_matches(jsonb) to service_role;

-- ===============================================================
-- 6. "Request this": a home with a need asks for another home's surplus
-- ===============================================================
create function public.request_surplus(p_surplus_post_id uuid, p_my_need_post_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_mine uuid := public.my_institution_id();
  v_s    record;
  v_n    record;
  v_m    record;
  v_id   uuid;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  if v_mine is null then
    raise exception 'Only a registered home can request surplus' using errcode = '42501';
  end if;

  select p.id, p.institution_id, p.kind, p.status, p.item, p.expires_at,
         coalesce(c.parent_slug, c.slug) as family, i.status as inst_status
    into v_n
    from public.posts p
    join public.categories c on c.slug = p.category
    join public.institutions i on i.id = p.institution_id
   where p.id = p_my_need_post_id;

  if not found or v_n.institution_id <> v_mine or v_n.kind <> 'need' then
    raise exception 'Pick one of your own needs' using errcode = '42501';
  end if;
  if v_n.status <> 'open' or v_n.inst_status not in ('verified_docs', 'verified_visited', 'trusted') then
    raise exception 'Your need must be open (and your home verified) to request surplus' using errcode = '55000';
  end if;

  select p.id, p.institution_id, p.kind, p.status, p.item, p.expires_at,
         coalesce(c.parent_slug, c.slug) as family, i.status as inst_status, i.name as inst_name
    into v_s
    from public.posts p
    join public.categories c on c.slug = p.category
    join public.institutions i on i.id = p.institution_id
   where p.id = p_surplus_post_id;

  if not found or v_s.kind <> 'surplus' then
    raise exception 'That is not a surplus post' using errcode = '23514';
  end if;
  if v_s.institution_id = v_mine then
    raise exception 'You cannot request your own surplus' using errcode = '42501';
  end if;
  if v_s.status <> 'open'
     or (v_s.expires_at is not null and v_s.expires_at <= now())
     or v_s.inst_status not in ('verified_docs', 'verified_visited', 'trusted')
     or public.surplus_available(v_s.id) <= 0 then
    raise exception 'This surplus is no longer available' using errcode = '55000';
  end if;
  if v_s.family <> v_n.family then
    raise exception 'This surplus is a different kind of item from your need' using errcode = '23514';
  end if;

  -- One match per surplus/need pair: asking twice returns the same match.
  select id, status into v_m from public.matches
   where surplus_post_id = v_s.id and need_post_id = v_n.id;
  if found then
    if v_m.status = 'declined' then
      raise exception 'The other home has already declined this' using errcode = '55000';
    end if;
    return v_m.id;
  end if;

  insert into public.matches
    (surplus_post_id, need_post_id, surplus_institution_id, need_institution_id,
     score, reason, source, requested_by)
  values
    (v_s.id, v_n.id, v_s.institution_id, v_mine,
     null, left('Requested for: ' || v_n.item, 300), 'request', v_uid)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.request_surplus(uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_surplus(uuid, uuid) to authenticated;

-- ===============================================================
-- 7. accept_match() / decline_match(): the surplus home decides
-- ===============================================================
create function public.accept_match(p_match_id uuid, p_quantity numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mine      uuid := public.my_institution_id();
  v_m         public.matches;
  v_available numeric;
  v_unit      text;
  v_pledge    uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;

  select * into v_m from public.matches where id = p_match_id for update;

  if not found or v_mine is null or v_m.surplus_institution_id <> v_mine then
    raise exception 'Only the home that has the surplus can accept this match' using errcode = '42501';
  end if;
  if v_m.status <> 'suggested' then
    raise exception 'This match is already %', v_m.status using errcode = '55000';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be more than zero' using errcode = '22023';
  end if;

  -- Lock the surplus so two acceptances can't give away the same units.
  select unit into v_unit from public.posts where id = v_m.surplus_post_id for update;
  v_available := public.surplus_available(v_m.surplus_post_id);
  if p_quantity > v_available then
    raise exception 'You only have % % of this surplus left to give', v_available, v_unit
      using errcode = '23514';
  end if;

  -- A normal pledge: create_pledge checks the need is open, not ours, and not over-pledged.
  v_pledge := public.create_pledge(v_m.need_post_id, p_quantity, v_m.surplus_post_id);

  update public.matches
     set status = 'accepted', pledge_id = v_pledge, updated_at = now()
   where id = p_match_id;

  return v_pledge;
end;
$$;

create function public.decline_match(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mine uuid := public.my_institution_id();
  v_m    public.matches;
begin
  select * into v_m from public.matches where id = p_match_id for update;

  if not found or v_mine is null or v_m.surplus_institution_id <> v_mine then
    raise exception 'Only the home that has the surplus can decline this match' using errcode = '42501';
  end if;
  if v_m.status <> 'suggested' then
    raise exception 'This match is already %', v_m.status using errcode = '55000';
  end if;

  update public.matches set status = 'declined', updated_at = now() where id = p_match_id;
end;
$$;

revoke all on function public.accept_match(uuid, numeric) from public, anon, authenticated;
revoke all on function public.decline_match(uuid)         from public, anon, authenticated;
grant execute on function public.accept_match(uuid, numeric) to authenticated;
grant execute on function public.decline_match(uuid)         to authenticated;

-- ===============================================================
-- 8. my_matches(): everything the Suggested matches screen needs
-- ===============================================================
create function public.my_matches()
returns table (
  match_id               uuid,
  my_side                text,          -- 'giver' (we have the surplus) or 'receiver' (we have the need)
  surplus_post_id        uuid,
  surplus_item           text,
  surplus_unit           text,
  surplus_available      numeric,
  need_post_id           uuid,
  need_item              text,
  need_unit              text,
  need_remaining         numeric,
  need_urgency           public.post_urgency,
  other_institution_name text,
  distance_km            numeric,
  score                  numeric,
  reason                 text,
  source                 public.match_source,
  status                 public.match_status,
  pledge_id              uuid,
  created_at             timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.id,
    case when m.surplus_institution_id = me.id then 'giver' else 'receiver' end,
    s.id, s.item, s.unit, public.surplus_available(s.id),
    n.id, n.item, n.unit, public.need_remaining(n.id), n.urgency,
    other.name,
    round((extensions.st_distance(s.location, n.location) / 1000)::numeric, 1),
    m.score, m.reason, m.source, m.status, m.pledge_id, m.created_at
  from (select public.my_institution_id() as id) me
  join public.matches m
    on me.id in (m.surplus_institution_id, m.need_institution_id)
  join public.posts s on s.id = m.surplus_post_id
  join public.posts n on n.id = m.need_post_id
  join public.institutions other
    on other.id = case when m.surplus_institution_id = me.id
                       then m.need_institution_id else m.surplus_institution_id end
  order by (m.status = 'suggested') desc, m.score desc nulls last, m.created_at desc;
$$;

revoke all on function public.my_matches() from public, anon, authenticated;
grant execute on function public.my_matches() to authenticated;

-- ===============================================================
-- 9. transition_pledge(): same as 007, plus the surplus side on confirm
-- ===============================================================
create or replace function public.transition_pledge(
  p_pledge_id uuid,
  p_action    text,
  p_reason    text default null
)
returns public.pledge_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid := (select auth.uid());
  v_pledge      public.pledges;
  v_is_pledger  boolean;
  v_is_receiver boolean;
  v_next        public.pledge_status;
  v_reason      text := nullif(btrim(p_reason), '');
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;

  if char_length(v_reason) > 500 then
    raise exception 'Please keep the reason under 500 characters' using errcode = '22023';
  end if;
  -- A reason is only kept for a dispute or a cancellation.
  if p_action not in ('dispute', 'cancel') then
    v_reason := null;
  end if;

  -- Lock the pledge row: a second click waits here, then sees the new status.
  select * into v_pledge from public.pledges where id = p_pledge_id for update;

  -- coalesce: a user with no institution gets NULL from my_institution_id(),
  -- and NULL must count as "not the receiver", never as "unknown".
  v_is_pledger  := coalesce(found and v_pledge.pledger_id = v_uid, false);
  v_is_receiver := coalesce(found and v_pledge.receiving_institution_id = public.my_institution_id(), false);

  if not (v_is_pledger or v_is_receiver) then
    raise exception 'Pledge not found, or not yours' using errcode = '42501';
  end if;

  case p_action
    when 'start' then
      if not v_is_pledger then
        raise exception 'Only the person who pledged can start the delivery' using errcode = '42501';
      end if;
      if v_pledge.status <> 'pledged' then
        raise exception 'Cannot start: the pledge is %', v_pledge.status using errcode = '55000';
      end if;
      v_next := 'in_transit';

    when 'deliver' then
      if not v_is_pledger then
        raise exception 'Only the person who pledged can mark it delivered' using errcode = '42501';
      end if;
      if v_pledge.status <> 'in_transit' then
        raise exception 'Cannot mark delivered: the pledge is %', v_pledge.status using errcode = '55000';
      end if;
      v_next := 'delivered';

    when 'cancel' then
      if not v_is_pledger then
        raise exception 'Only the person who pledged can cancel' using errcode = '42501';
      end if;
      if v_pledge.status not in ('pledged', 'in_transit') then
        raise exception 'Cannot cancel: the pledge is %', v_pledge.status using errcode = '55000';
      end if;
      v_next := 'cancelled';

    when 'confirm' then
      if not v_is_receiver then
        raise exception 'Only the receiving home can confirm' using errcode = '42501';
      end if;
      if v_pledge.status <> 'delivered' then
        raise exception 'Cannot confirm: the pledge is %', v_pledge.status using errcode = '55000';
      end if;
      v_next := 'confirmed';

    when 'dispute' then
      if not v_is_receiver then
        raise exception 'Only the receiving home can report a problem' using errcode = '42501';
      end if;
      if v_pledge.status <> 'delivered' then
        raise exception 'Cannot dispute: the pledge is %', v_pledge.status using errcode = '55000';
      end if;
      if v_reason is null or char_length(v_reason) < 3 then
        raise exception 'Please say what went wrong' using errcode = '22023';
      end if;
      v_next := 'disputed';

    else
      raise exception 'Unknown action: %', p_action using errcode = '22023';
  end case;

  update public.pledges
     set status = v_next,
         dispute_reason = case when v_next = 'disputed' then v_reason else dispute_reason end,
         updated_at = now()
   where id = p_pledge_id;

  insert into public.pledge_events (pledge_id, from_status, to_status, actor_id, reason)
  values (p_pledge_id, v_pledge.status, v_next, v_uid, v_reason);

  if v_next = 'confirmed' then
    -- Need side: count it as delivered; the need is matched when fully met.
    update public.posts
       set fulfilled_quantity = fulfilled_quantity + v_pledge.quantity,
           status = case when fulfilled_quantity + v_pledge.quantity >= quantity
                         then 'matched'::public.post_status
                         else status end
     where id = v_pledge.need_post_id;

    -- Surplus side (new in 008): count it as given; the surplus is matched when all given.
    if v_pledge.surplus_post_id is not null then
      update public.posts
         set given_quantity = given_quantity + v_pledge.quantity,
             status = case when given_quantity + v_pledge.quantity >= quantity
                           then 'matched'::public.post_status
                           else status end
       where id = v_pledge.surplus_post_id;
    end if;
  end if;

  return v_next;
end;
$$;

-- ===============================================================
-- 10. nearby_posts(): surplus now shows what's left to give
--     (same signature and columns as 007; only remaining_quantity changes)
-- ===============================================================
create or replace function public.nearby_posts(
  p_lat       double precision,
  p_lng       double precision,
  p_radius_km double precision default 10,
  p_kind      public.post_kind default null,
  p_category  text default null
)
returns table (
  post_id            uuid,
  institution_id     uuid,
  institution_name   text,
  institution_type   public.institution_type,
  kind               public.post_kind,
  category           text,
  item               text,
  quantity           numeric,
  unit               text,
  urgency            public.post_urgency,
  expires_at         timestamptz,
  distance_km        numeric,
  created_at         timestamptz,
  remaining_quantity numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_point extensions.geography;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to search nearby posts' using errcode = '28000';
  end if;

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Location is not valid' using errcode = '22023';
  end if;

  if p_radius_km is null or p_radius_km <= 0 or p_radius_km > 100 then
    raise exception 'Radius must be between 0 and 100 km' using errcode = '22023';
  end if;

  v_point := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;

  return query
  select * from (
    select
      p.id,
      i.id,
      i.name,
      i.type,
      p.kind,
      p.category,
      p.item,
      p.quantity,
      p.unit,
      p.urgency,
      p.expires_at,
      round((extensions.st_distance(p.location, v_point) / 1000)::numeric, 1),
      p.created_at,
      case when p.kind = 'need' then public.need_remaining(p.id)
           else public.surplus_available(p.id) end
    from public.posts p
    join public.institutions i on i.id = p.institution_id
    join public.categories c   on c.slug = p.category
    where p.status = 'open'
      and i.status in ('verified_docs', 'verified_visited', 'trusted')
      and (p.expires_at is null or p.expires_at > now())
      and extensions.st_dwithin(p.location, v_point, p_radius_km * 1000)
      and (p_kind is null or p.kind = p_kind)
      and (p_category is null or p.category = p_category or c.parent_slug = p_category)
  ) r (post_id, institution_id, institution_name, institution_type, kind, category, item,
       quantity, unit, urgency, expires_at, distance_km, created_at, remaining_quantity)
  where r.remaining_quantity > 0
  order by r.distance_km, r.urgency desc, r.created_at desc
  limit 100;
end;
$$;
