-- 009_matching_fixes.sql
-- CareBridge migration 009: fixes from the attack review of migration 008.
-- 008 is already merged, so these changes come as a new migration
-- (merged migrations are never edited). Every function keeps its name,
-- parameters and permissions; only the bodies change.
--
--   1. create_pledge: when a home gives from its own surplus, the surplus is
--      locked first, must be the same kind of item as the need, and must have
--      enough left. Before, calling create_pledge directly skipped the checks
--      that accept_match does.
--   2. request_surplus: at most 20 new requests a day per person.
--   3. transition_pledge: cancelling a pledge that came from a match puts the
--      match back to 'suggested', so it can be accepted again.
--   4. my_matches: hides suggestions whose posts are no longer open.

-- ===============================================================
-- 1. create_pledge
-- ===============================================================
create or replace function public.create_pledge(
  p_need_post_id    uuid,
  p_quantity        numeric,
  p_surplus_post_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_mine      uuid := public.my_institution_id();
  v_post      record;
  v_s         record;
  v_committed numeric;
  v_name      text;
  v_id        uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to pledge' using errcode = '28000';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be more than zero' using errcode = '22023';
  end if;

  -- Rate limit: stops someone pledging-and-cancelling to harvest phone numbers.
  if (select count(*) from public.pledges
       where pledger_id = v_uid and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You can make up to 10 pledges a day. Please complete or cancel some first.'
      using errcode = '54000';
  end if;

  -- Giving from our own surplus: lock that surplus FIRST (same order as
  -- accept_match), so two pledges can't give away the same units.
  if p_surplus_post_id is not null then
    select s.id, s.unit, coalesce(c.parent_slug, c.slug) as family
      into v_s
      from public.posts s
      join public.categories c on c.slug = s.category
     where s.id = p_surplus_post_id
       and s.kind = 'surplus'
       and s.status = 'open'
       and s.institution_id = v_mine
       for update of s;
    if not found then
      raise exception 'That surplus post is not one of your open surplus posts' using errcode = '42501';
    end if;
  end if;

  -- Lock the need so two pledges at the same moment can't both take the last units.
  select p.id, p.kind, p.status, p.item, p.unit, p.quantity, p.expires_at,
         p.institution_id, i.name as inst_name, i.status as inst_status
    into v_post
    from public.posts p
    join public.institutions i on i.id = p.institution_id
   where p.id = p_need_post_id
     for update of p;

  if not found then
    raise exception 'Post not found' using errcode = '22023';
  end if;
  if v_post.kind <> 'need' then
    raise exception 'You can only pledge to a need, not to surplus' using errcode = '23514';
  end if;
  if v_post.institution_id = v_mine then
    raise exception 'You cannot pledge to your own institution''s need' using errcode = '42501';
  end if;
  if v_post.status <> 'open'
     or (v_post.expires_at is not null and v_post.expires_at <= now())
     or v_post.inst_status not in ('verified_docs', 'verified_visited', 'trusted') then
    raise exception 'This need is not open for pledges' using errcode = '55000';
  end if;

  select coalesce(sum(quantity), 0) into v_committed
    from public.pledges
   where need_post_id = p_need_post_id and status <> 'cancelled';

  if p_quantity > v_post.quantity - v_committed then
    raise exception 'Only % % more needed', v_post.quantity - v_committed, v_post.unit
      using errcode = '23514';
  end if;

  if p_surplus_post_id is not null then
    if v_s.family <> (select coalesce(c.parent_slug, c.slug)
                        from public.posts p join public.categories c on c.slug = p.category
                       where p.id = p_need_post_id) then
      raise exception 'This surplus is a different kind of item from the need' using errcode = '23514';
    end if;
    if p_quantity > public.surplus_available(p_surplus_post_id) then
      raise exception 'You only have % % of this surplus left to give',
        public.surplus_available(p_surplus_post_id), v_s.unit using errcode = '23514';
    end if;
  end if;

  select coalesce(nullif(btrim(display_name), ''), 'A donor') into v_name
    from public.profiles where id = v_uid;

  insert into public.pledges
    (need_post_id, receiving_institution_id, surplus_post_id, pledger_id, quantity,
     need_item, need_unit, receiving_institution_name, pledger_name)
  values
    (p_need_post_id, v_post.institution_id, p_surplus_post_id, v_uid, p_quantity,
     v_post.item, v_post.unit, v_post.inst_name, coalesce(v_name, 'A donor'))
  returning id into v_id;

  insert into public.pledge_events (pledge_id, from_status, to_status, actor_id)
  values (v_id, null, 'pledged', v_uid);

  return v_id;
end;
$$;

-- ===============================================================
-- 2. request_surplus
-- ===============================================================
create or replace function public.request_surplus(p_surplus_post_id uuid, p_my_need_post_id uuid)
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

  -- Spam limit: at most 20 new requests a day per person.
  if (select count(*) from public.matches
       where requested_by = v_uid and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'You can send up to 20 requests a day' using errcode = '54000';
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

-- ===============================================================
-- 3. transition_pledge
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

  -- New in 009: if this pledge came from an accepted match, a cancel re-opens that match.
  if v_next = 'cancelled' then
    update public.matches
       set status = 'suggested', pledge_id = null, updated_at = now()
     where pledge_id = p_pledge_id;
  end if;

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
-- 4. my_matches
-- ===============================================================
create or replace function public.my_matches()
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
  where not (m.status = 'suggested' and (s.status <> 'open' or n.status <> 'open'))
  order by (m.status = 'suggested') desc, m.score desc nulls last, m.created_at desc;
$$;
