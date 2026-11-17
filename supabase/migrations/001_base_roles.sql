-- 001_base_roles.sql
-- CareBridge migration 001: extensions, profiles, user_roles.
-- Rebuild everything with: supabase db reset
-- After this is merged, never edit it. Add a new migration instead.

-- ---------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------
-- PostGIS lives in the "extensions" schema (the Supabase convention).
create extension if not exists postgis with schema extensions;

-- ---------------------------------------------------------------
-- Role type
-- ---------------------------------------------------------------
create type public.app_role as enum ('institution', 'donor', 'admin');

-- ---------------------------------------------------------------
-- profiles: one row per user, created by a trigger on signup
-- ---------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  created_at   timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Supabase grants broad table privileges to anon/authenticated by default.
-- Remove them all, then give back only what the app needs.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;  -- only this column

create policy "profiles: read own"
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

create policy "profiles: update own"
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- No INSERT policy: only the signup trigger creates profiles.
-- No DELETE policy: profiles disappear only when the auth user is deleted.

-- ---------------------------------------------------------------
-- user_roles: who is an institution, donor or admin
-- ---------------------------------------------------------------
create table public.user_roles (
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.app_role not null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

alter table public.user_roles enable row level security;

revoke all on public.user_roles from anon, authenticated;
grant select on public.user_roles to authenticated;  -- read only, nothing else

create policy "user_roles: read own"
  on public.user_roles
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- There are deliberately NO insert, update or delete policies and NO such
-- grants. Roles change only through trusted code that runs as the table
-- owner: the signup trigger below (donor), the register_institution function
-- (institution, a later migration), or an admin by hand in SQL.

-- ---------------------------------------------------------------
-- Signup trigger: create the profile and the default donor role
-- ---------------------------------------------------------------
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''   -- empty on purpose: every name below is fully qualified
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(new.raw_user_meta_data ->> 'display_name', 80));

  -- The role is always 'donor'. Nothing the user sends at signup
  -- (including raw_user_meta_data) can change this.
  insert into public.user_roles (user_id, role)
  values (new.id, 'donor');

  return new;
end;
$$;

-- Only the trigger should run this function, never a logged-in user.
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------
-- Making an admin (by hand, in the SQL editor as postgres, never from the app):
--   insert into public.user_roles (user_id, role)
--   values ('<user uuid>', 'admin');
-- ---------------------------------------------------------------
