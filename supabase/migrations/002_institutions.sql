-- 002_institutions.sql
-- CareBridge migration 002: institutions, institution_documents, is_admin(),
-- register_institution(), and the private institution-docs storage bucket.
-- Depends on 001 (user_roles). Rebuild everything with: supabase db reset
--
-- Security design (see the attack list in the Prompt B review):
--   * Owners can NOT insert institutions directly. Creation goes only through
--     register_institution(), which forces status = 'pending' and owner = caller.
--   * RLS cannot restrict COLUMNS, so column-level GRANTs do that job: an owner
--     may update contact_phone and nothing else (not status, name, location...).
--   * Owners can insert document rows (3 columns only) but never review them.
--   * The storage bucket is private; the folder name must be the caller's
--     institution id.

-- ---------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------
create type public.institution_type   as enum ('orphanage', 'old_age_home');
create type public.institution_status as enum
  ('pending', 'verified_docs', 'verified_visited', 'trusted', 'expired', 'suspended');
create type public.doc_result         as enum ('pending', 'accepted', 'rejected');

-- ---------------------------------------------------------------
-- is_admin(): true if the caller has the admin role in user_roles.
-- Reads user_roles, never the login token's metadata (users can edit that).
-- ---------------------------------------------------------------
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated;  -- policies call it as the user

-- ---------------------------------------------------------------
-- institutions
-- ---------------------------------------------------------------
create table public.institutions (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null unique references auth.users (id) on delete cascade,  -- one institution per account
  name          text not null check (char_length(btrim(name)) between 2 and 120),
  type          public.institution_type not null,
  address       text not null check (char_length(btrim(address)) between 5 and 300),
  location      extensions.geography(Point, 4326) not null,
  contact_phone text not null check (contact_phone ~ '^\+?[0-9][0-9 -]{6,18}$'),
  status        public.institution_status not null default 'pending',
  verified_by   uuid references auth.users (id) on delete set null,
  verified_at   timestamptz,
  expires_at    timestamptz,
  created_at    timestamptz not null default now()
);

create index institutions_location_gix on public.institutions using gist (location);
create index institutions_status_idx   on public.institutions (status);

alter table public.institutions enable row level security;

revoke all on public.institutions from anon, authenticated;
grant select on public.institutions to authenticated;
grant update (contact_phone) on public.institutions to authenticated;  -- the ONLY column an owner may change

create policy "institutions: owner or admin reads"
  on public.institutions
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_admin()));

create policy "institutions: owner updates own"
  on public.institutions
  for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- No INSERT policy or grant: use register_institution().
-- No DELETE policy or grant.
-- No admin UPDATE policy: admin status changes come from security definer
-- functions in a later migration, and are logged by the audit trigger (003).

-- ---------------------------------------------------------------
-- institution_documents
-- ---------------------------------------------------------------
create table public.institution_documents (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  doc_type       text not null check (doc_type ~ '^[a-z0-9_]{2,50}$'),
  file_path      text not null check (char_length(file_path) <= 300 and position('..' in file_path) = 0),
  uploaded_at    timestamptz not null default now(),
  reviewed_by    uuid references auth.users (id) on delete set null,
  reviewed_at    timestamptz,
  result         public.doc_result not null default 'pending',
  -- the stored path must live in this institution's own folder
  constraint file_path_in_own_folder check (file_path like institution_id::text || '/%')
);

create index institution_documents_institution_idx on public.institution_documents (institution_id);

alter table public.institution_documents enable row level security;

revoke all on public.institution_documents from anon, authenticated;
grant select on public.institution_documents to authenticated;
grant insert (institution_id, doc_type, file_path) on public.institution_documents to authenticated;
-- reviewed_by, reviewed_at and result are never writable by an owner.

create policy "documents: owner or admin reads"
  on public.institution_documents
  for select
  to authenticated
  using (
    (select public.is_admin())
    or exists (
      select 1 from public.institutions i
      where i.id = institution_documents.institution_id
        and i.owner_id = (select auth.uid())
    )
  );

create policy "documents: owner adds to own pending or expired institution"
  on public.institution_documents
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.institutions i
      where i.id = institution_documents.institution_id
        and i.owner_id = (select auth.uid())
        and i.status in ('pending', 'expired')
    )
  );

-- No UPDATE or DELETE grants: owners add a new row to replace a wrong file.
-- Admin review (reviewed_by, result) comes from a security definer function later.

-- ---------------------------------------------------------------
-- register_institution(): the only way an institution gets created
-- ---------------------------------------------------------------
create function public.register_institution(
  p_name    text,
  p_type    public.institution_type,
  p_address text,
  p_lat     double precision,
  p_lng     double precision,
  p_phone   text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'You must be signed in to register an institution' using errcode = '28000';
  end if;

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Location is not valid' using errcode = '22023';
  end if;

  if exists (select 1 from public.institutions where owner_id = v_uid) then
    raise exception 'This account has already registered an institution' using errcode = '23505';
  end if;

  -- status is not passed in: it takes the table default, 'pending'
  insert into public.institutions (owner_id, name, type, address, location, contact_phone)
  values (
    v_uid, p_name, p_type, p_address,
    extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
    p_phone
  )
  returning id into v_id;

  insert into public.user_roles (user_id, role)
  values (v_uid, 'institution')
  on conflict do nothing;

  return v_id;
end;
$$;

revoke all on function public.register_institution(text, public.institution_type, text, double precision, double precision, text)
  from public, anon, authenticated;
grant execute on function public.register_institution(text, public.institution_type, text, double precision, double precision, text)
  to authenticated;

-- ---------------------------------------------------------------
-- Storage: private bucket for verification documents
-- File path convention: <institution_id>/<doc_type>-<filename>
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'institution-docs', 'institution-docs', false,
  5242880,                                         -- 5 MB
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- (RLS is already enabled on storage.objects by Supabase.)

create policy "institution-docs: owner or admin reads"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'institution-docs'
    and (
      (select public.is_admin())
      or exists (
        select 1 from public.institutions i
        where i.owner_id = (select auth.uid())
          and i.id::text = (storage.foldername(objects.name))[1]
      )
    )
  );

create policy "institution-docs: owner uploads to own folder"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'institution-docs'
    and exists (
      select 1 from public.institutions i
      where i.owner_id = (select auth.uid())
        and i.id::text = (storage.foldername(objects.name))[1]
        and i.status in ('pending', 'expired')
    )
  );

-- No update or delete policies: owners cannot overwrite or remove evidence.
