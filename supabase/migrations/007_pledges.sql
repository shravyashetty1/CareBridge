-- 007_pledges.sql
-- CareBridge migration 007: admin approve/reject, pledges with a state machine,
-- delivery contact sharing, and remaining quantities in nearby_posts().
-- Depends on 001-006.
--
-- Pledge state machine (only through transition_pledge):
--
--   pledged --start--> in_transit --deliver--> delivered --confirm--> confirmed
--      |                   |                       |
--      +------cancel-------+                       +--dispute--> disputed
--      v                   v
--   cancelled           cancelled
--
--   start / deliver / cancel : the pledger
--   confirm / dispute        : the receiving home (dispute needs a reason)

-- ===============================================================
-- 1. Admin actions
-- ===============================================================
create function public.approve_institution(p_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.institution_status;
begin
  if not public.is_admin() then
    raise exception 'Only admins can approve institutions' using errcode = '42501';
  end if;

  select status into v_status from public.institutions where id = p_id for update;
  if not found then
    raise exception 'Institution not found' using errcode = '22023';
  end if;
  if v_status not in ('pending', 'expired') then
    raise exception 'Only pending or expired institutions can be approved (this one is %)', v_status
      using errcode = '55000';
  end if;

  perform set_config('carebridge.audit_reason', coalesce(p_reason, 'Approved'), true);

  update public.institutions
     set status      = 'verified_docs',
         verified_by = (select auth.uid()),
         verified_at = now(),
         expires_at  = now() + interval '12 months'
   where id = p_id;

  update public.institution_documents
     set result = 'accepted', reviewed_by = (select auth.uid()), reviewed_at = now()
   where institution_id = p_id and result = 'pending';

  perform set_config('carebridge.audit_reason', '', true);
end;
$$;

create function public.reject_institution(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.institution_status;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reject institutions' using errcode = '42501';
  end if;

  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'A reason is required to reject an institution' using errcode = '22023';
  end if;

  select status into v_status from public.institutions where id = p_id for update;
  if not found then
    raise exception 'Institution not found' using errcode = '22023';
  end if;
  if v_status = 'suspended' then
    raise exception 'This institution is already suspended' using errcode = '55000';
  end if;

  perform set_config('carebridge.audit_reason', p_reason, true);

  update public.institutions set status = 'suspended' where id = p_id;

  update public.institution_documents
     set result = 'rejected', reviewed_by = (select auth.uid()), reviewed_at = now()
   where institution_id = p_id and result = 'pending';

  perform set_config('carebridge.audit_reason', '', true);
end;
$$;

revoke all on function public.approve_institution(uuid, text) from public, anon, authenticated;
revoke all on function public.reject_institution(uuid, text)  from public, anon, authenticated;
grant execute on function public.approve_institution(uuid, text) to authenticated;
grant execute on function public.reject_institution(uuid, text)  to authenticated;

-- ===============================================================
-- 2. posts: track how much of a need has been delivered
-- ===============================================================
alter table public.posts
  add column fulfilled_quantity numeric not null default 0 check (fulfilled_quantity >= 0);

grant select (fulfilled_quantity) on public.posts to authenticated;   -- readable, never writable by users

-- ===============================================================
-- 3. pledges and their history
-- ===============================================================
create type public.pledge_status as enum
  ('pledged', 'in_transit', 'delivered', 'confirmed', 'disputed', 'cancelled');

create table public.pledges (
  id                         uuid primary key default gen_random_uuid(),
  need_post_id               uuid not null references public.posts (id) on delete cascade,
  receiving_institution_id   uuid not null references public.institutions (id) on delete cascade,
  surplus_post_id            uuid references public.posts (id) on delete set null,  -- set when a home gives from its own surplus
  pledger_id                 uuid not null references auth.users (id) on delete cascade,
  quantity                   numeric not null check (quantity > 0),
  status                     public.pledge_status not null default 'pledged',
  dispute_reason             text check (char_length(dispute_reason) <= 1000),
  -- snapshots, so both sides can still read the pledge after the post closes
  need_item                  text not null,
  need_unit                  text not null,
  receiving_institution_name text not null,
  pledger_name               text not null,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);

create index pledges_need_idx      on public.pledges (need_post_id);
create index pledges_pledger_idx   on public.pledges (pledger_id);
create index pledges_receiving_idx on public.pledges (receiving_institution_id);

alter table public.pledges enable row level security;

revoke all on public.pledges from anon, authenticated;
grant select on public.pledges to authenticated;
-- No insert, update or delete: only create_pledge() and transition_pledge().

create policy "pledges: pledger, receiving home or admin reads"
  on public.pledges
  for select
  to authenticated
  using (
    pledger_id = (select auth.uid())
    or receiving_institution_id = (select public.my_institution_id())
    or (select public.is_admin())
  );

create table public.pledge_events (
  id          bigint generated always as identity primary key,
  pledge_id   uuid not null references public.pledges (id) on delete cascade,
  from_status public.pledge_status,          -- NULL for the pledge being created
  to_status   public.pledge_status not null,
  actor_id    uuid,
  reason      text,
  at          timestamptz not null default now()
);

create index pledge_events_pledge_idx on public.pledge_events (pledge_id, id);

alter table public.pledge_events enable row level security;

revoke all on public.pledge_events from anon, authenticated;
grant select on public.pledge_events to authenticated;

-- Whoever can read the pledge can read its history (the subquery runs under pledges' RLS).
create policy "pledge_events: readable with the pledge"
  on public.pledge_events
  for select
  to authenticated
  using (exists (select 1 from public.pledges p where p.id = pledge_events.pledge_id));

-- ===============================================================
-- 4. create_pledge(): the only way to make a pledge
-- ===============================================================
create function public.create_pledge(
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

  if p_surplus_post_id is not null and not exists (
       select 1 from public.posts s
        where s.id = p_surplus_post_id
          and s.kind = 'surplus'
          and s.status = 'open'
          and s.institution_id = v_mine) then
    raise exception 'That surplus post is not one of your open surplus posts' using errcode = '42501';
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

revoke all on function public.create_pledge(uuid, numeric, uuid) from public, anon, authenticated;
grant execute on function public.create_pledge(uuid, numeric, uuid) to authenticated;

-- ===============================================================
-- 5. transition_pledge(): the state machine
-- ===============================================================
create function public.transition_pledge(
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

  -- On confirm, count the delivered quantity against the need; close it when met.
  if v_next = 'confirmed' then
    update public.posts
       set fulfilled_quantity = fulfilled_quantity + v_pledge.quantity,
           status = case when fulfilled_quantity + v_pledge.quantity >= quantity
                         then 'matched'::public.post_status
                         else status end
     where id = v_pledge.need_post_id;
  end if;

  return v_next;
end;
$$;

revoke all on function public.transition_pledge(uuid, text, text) from public, anon, authenticated;
grant execute on function public.transition_pledge(uuid, text, text) to authenticated;

-- ===============================================================
-- 6. get_pledge_contact(): delivery details for the pledger only
-- ===============================================================
create function public.get_pledge_contact(p_pledge_id uuid)
returns table (institution_name text, contact_person text, contact_phone text, address text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
       select 1 from public.pledges
        where id = p_pledge_id
          and pledger_id = (select auth.uid())
          and status <> 'cancelled') then
    raise exception 'Contact details are shared only with the person delivering an active pledge'
      using errcode = '42501';
  end if;

  return query
  select i.name, i.contact_person, i.contact_phone, i.address
    from public.pledges pl
    join public.institutions i on i.id = pl.receiving_institution_id
   where pl.id = p_pledge_id;
end;
$$;

revoke all on function public.get_pledge_contact(uuid) from public, anon, authenticated;
grant execute on function public.get_pledge_contact(uuid) to authenticated;

-- ===============================================================
-- 7. nearby_posts(): now also returns remaining_quantity, and hides
--    needs that are already fully pledged. (Same columns as before,
--    with remaining_quantity added at the end.)
-- ===============================================================
drop function public.nearby_posts(double precision, double precision, double precision, public.post_kind, text);

create function public.nearby_posts(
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
    case when p.kind = 'need' then p.quantity - pl.committed else p.quantity end
  from public.posts p
  join public.institutions i on i.id = p.institution_id
  join public.categories c   on c.slug = p.category
  cross join lateral (
    select coalesce(sum(x.quantity), 0) as committed
      from public.pledges x
     where x.need_post_id = p.id and x.status <> 'cancelled'
  ) pl
  where p.status = 'open'
    and i.status in ('verified_docs', 'verified_visited', 'trusted')
    and (p.expires_at is null or p.expires_at > now())
    and extensions.st_dwithin(p.location, v_point, p_radius_km * 1000)
    and (p_kind is null or p.kind = p_kind)
    and (p_category is null or p.category = p_category or c.parent_slug = p_category)
    and (p.kind = 'surplus' or p.quantity - pl.committed > 0)
  order by extensions.st_distance(p.location, v_point), p.urgency desc, p.created_at desc
  limit 100;
end;
$$;

revoke all on function public.nearby_posts(double precision, double precision, double precision, public.post_kind, text)
  from public, anon, authenticated;
grant execute on function public.nearby_posts(double precision, double precision, double precision, public.post_kind, text)
  to authenticated;
