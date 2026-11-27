-- 006_posts.sql
-- CareBridge migration 006: categories, posts (needs and surplus), and the
-- nearby_posts() search. Depends on 002 (institutions, is_admin) and 004.
--
-- Security design:
--   * Posts are written only for the caller's own institution (RLS + trigger).
--   * A post goes live ('open') only if the institution is verified (trigger).
--   * Perishable SURPLUS needs a future expiry date (trigger). For a need,
--     expires_at is an optional "needed by" date.
--   * 'matched' and 'expired' are set by the system (pledge and expiry
--     functions later), never directly by app users.
--   * Drafts are visible only to their owner; other signed-in users see open,
--     unexpired posts of verified institutions.
--   * posts.location (the institution's exact point) is NOT readable by app
--     users; nearby_posts() returns a rounded distance instead. No phone
--     numbers or addresses are reachable through posts.

-- ---------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------
create type public.category_scope as enum ('orphanage', 'old_age_home', 'both');
create type public.post_kind      as enum ('need', 'surplus');
create type public.post_urgency   as enum ('low', 'medium', 'urgent');   -- order matters: urgent sorts highest
create type public.post_status    as enum ('draft', 'open', 'matched', 'closed', 'expired');

-- ---------------------------------------------------------------
-- Helpers used by the policies below
-- ---------------------------------------------------------------
create function public.my_institution_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.institutions where owner_id = (select auth.uid());
$$;

revoke all on function public.my_institution_id() from public, anon, authenticated;
grant execute on function public.my_institution_id() to authenticated;

create function public.is_institution_verified(p_institution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.institutions
    where id = p_institution_id
      and status in ('verified_docs', 'verified_visited', 'trusted')
  );
$$;

revoke all on function public.is_institution_verified(uuid) from public, anon, authenticated;
grant execute on function public.is_institution_verified(uuid) to authenticated;

-- ---------------------------------------------------------------
-- categories
-- ---------------------------------------------------------------
create table public.categories (
  slug        text primary key check (slug ~ '^[a-z0-9_]{2,40}$'),
  name        text not null check (char_length(name) between 2 and 60),
  parent_slug text references public.categories (slug),
  perishable  boolean not null default false,
  applies_to  public.category_scope not null default 'both',
  sort_order  int not null default 0
);

alter table public.categories enable row level security;

revoke all on public.categories from anon, authenticated;
grant select on public.categories to authenticated;

create policy "categories: signed-in users read"
  on public.categories
  for select
  to authenticated
  using (true);

-- No write grants: the list changes only through migrations.

insert into public.categories (slug, name, parent_slug, perishable, applies_to, sort_order) values
  ('food',             'Food',             null,   true,  'both',         1),
  ('rice_grains',      'Rice and grains',  'food', true,  'both',         2),
  ('cooked_food',      'Cooked food',      'food', true,  'both',         3),
  ('fruit_veg',        'Fruit and vegetables', 'food', true, 'both',      4),
  ('dairy',            'Dairy',            'food', true,  'both',         5),
  ('clothes',          'Clothes',          null,   false, 'both',         6),
  ('toys_books',       'Toys and books',   null,   false, 'orphanage',    7),
  ('school_supplies',  'School supplies',  null,   false, 'orphanage',    8),
  ('medical_supplies', 'Medical supplies', null,   true,  'both',         9),
  ('hygiene',          'Hygiene',          null,   false, 'both',        10),
  ('mobility_aids',    'Mobility aids',    null,   false, 'old_age_home', 11);

-- ---------------------------------------------------------------
-- posts
-- ---------------------------------------------------------------
create table public.posts (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  kind           public.post_kind not null,
  category       text not null references public.categories (slug),
  item           text not null check (char_length(btrim(item)) between 2 and 120),
  quantity       numeric not null check (quantity > 0 and quantity <= 100000),
  unit           text not null check (unit in ('kg', 'litres', 'pieces', 'packets', 'pairs', 'sets', 'boxes')),
  urgency        public.post_urgency not null default 'medium',
  expires_at     timestamptz,
  status         public.post_status not null default 'draft',
  location       extensions.geography(Point, 4326) not null,   -- copied from the institution by the trigger
  created_at     timestamptz not null default now()
);

create index posts_location_gix   on public.posts using gist (location);
create index posts_status_idx     on public.posts (status);
create index posts_institution_idx on public.posts (institution_id);
create index posts_category_idx   on public.posts (category);

alter table public.posts enable row level security;

revoke all on public.posts from anon, authenticated;
-- every column EXCEPT location
grant select (id, institution_id, kind, category, item, quantity, unit, urgency, expires_at, status, created_at)
  on public.posts to authenticated;
grant insert (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
  on public.posts to authenticated;
grant update (item, quantity, unit, urgency, expires_at, status)
  on public.posts to authenticated;
-- No delete: owners close a post instead.

create policy "posts: owner, admin, or open posts of verified homes"
  on public.posts
  for select
  to authenticated
  using (
    institution_id = (select public.my_institution_id())
    or (select public.is_admin())
    or (
      status = 'open'
      and (expires_at is null or expires_at > now())
      and public.is_institution_verified(institution_id)
    )
  );

create policy "posts: owner inserts for own institution"
  on public.posts
  for insert
  to authenticated
  with check (institution_id = (select public.my_institution_id()));

create policy "posts: owner updates own"
  on public.posts
  for update
  to authenticated
  using (institution_id = (select public.my_institution_id()))
  with check (institution_id = (select public.my_institution_id()));

-- ---------------------------------------------------------------
-- Trigger: location copy, category, expiry, verification and status rules.
-- Runs as the caller (not security definer) so current_user tells app users
-- ('authenticated') apart from trusted system functions.
-- ---------------------------------------------------------------
create function public.posts_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_inst record;
  v_cat  record;
begin
  select id, type, status, location into v_inst
  from public.institutions
  where id = new.institution_id;

  if not found then
    raise exception 'You can only post for your own institution' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    new.location := v_inst.location;
  end if;

  select perishable, applies_to into v_cat
  from public.categories
  where slug = new.category;

  if not found then
    raise exception 'Unknown category: %', new.category using errcode = '23514';
  end if;

  if v_cat.applies_to <> 'both' and v_cat.applies_to::text <> v_inst.type::text then
    raise exception 'This category is not available for this type of institution' using errcode = '23514';
  end if;

  -- Perishable surplus needs an expiry date, and it must be in the future
  -- when it is set, changed, or when the post goes live.
  if v_cat.perishable and new.kind = 'surplus' then
    if new.expires_at is null then
      raise exception 'Perishable surplus needs an expiry date' using errcode = '23514';
    end if;
    if (tg_op = 'INSERT'
        or new.expires_at is distinct from old.expires_at
        or (new.status = 'open' and old.status is distinct from 'open'))
       and new.expires_at <= now() then
      raise exception 'Expiry date must be in the future' using errcode = '23514';
    end if;
  end if;

  -- Status rules for app users. 'matched' and 'expired' belong to the system.
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' and new.status not in ('draft', 'open') then
      raise exception 'A new post starts as draft or open' using errcode = '23514';
    end if;
    if tg_op = 'UPDATE' and new.status is distinct from old.status
       and (old.status in ('matched', 'expired') or new.status in ('matched', 'expired')) then
      raise exception 'Only the system can set or change matched and expired posts' using errcode = '42501';
    end if;
  end if;

  -- Only verified institutions can publish.
  if new.status = 'open'
     and (tg_op = 'INSERT' or old.status is distinct from 'open')
     and v_inst.status not in ('verified_docs', 'verified_visited', 'trusted') then
    raise exception 'Your institution must be verified before posts can go live' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.posts_before_write() from public, anon, authenticated;

create trigger posts_before_write
  before insert or update on public.posts
  for each row execute function public.posts_before_write();

-- ---------------------------------------------------------------
-- nearby_posts(): open posts near a point, nearest first.
-- Security definer so it can read the location column and institution names,
-- so it repeats the visibility rules itself and returns only safe columns.
-- ---------------------------------------------------------------
create function public.nearby_posts(
  p_lat       double precision,
  p_lng       double precision,
  p_radius_km double precision default 10,
  p_kind      public.post_kind default null,
  p_category  text default null
)
returns table (
  post_id          uuid,
  institution_id   uuid,
  institution_name text,
  institution_type public.institution_type,
  kind             public.post_kind,
  category         text,
  item             text,
  quantity         numeric,
  unit             text,
  urgency          public.post_urgency,
  expires_at       timestamptz,
  distance_km      numeric,
  created_at       timestamptz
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
    p.created_at
  from public.posts p
  join public.institutions i on i.id = p.institution_id
  join public.categories c   on c.slug = p.category
  where p.status = 'open'
    and i.status in ('verified_docs', 'verified_visited', 'trusted')
    and (p.expires_at is null or p.expires_at > now())
    and extensions.st_dwithin(p.location, v_point, p_radius_km * 1000)
    and (p_kind is null or p.kind = p_kind)
    and (p_category is null or p.category = p_category or c.parent_slug = p_category)
  order by extensions.st_distance(p.location, v_point), p.urgency desc, p.created_at desc
  limit 100;
end;
$$;

revoke all on function public.nearby_posts(double precision, double precision, double precision, public.post_kind, text)
  from public, anon, authenticated;
grant execute on function public.nearby_posts(double precision, double precision, double precision, public.post_kind, text)
  to authenticated;
