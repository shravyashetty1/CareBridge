-- 004_contact_person.sql
-- CareBridge migration 004: add the institution's contact person (a staff
-- member's name, e.g. the caretaker volunteers hand items to). Required.
-- Never a child's or resident's name.
--
-- Note: the column is NOT NULL, so this migration assumes the institutions
-- table is still empty (true for local resets and a fresh cloud project).

alter table public.institutions
  add column contact_person text not null
    check (char_length(btrim(contact_person)) between 2 and 80);

-- Owners may now update contact_person as well as contact_phone (staff change).
-- Column grants add up: contact_phone stays allowed from 002.
grant update (contact_person) on public.institutions to authenticated;

-- ---------------------------------------------------------------
-- register_institution() gets a p_contact_person parameter.
-- Postgres can't add a parameter with CREATE OR REPLACE, so drop and recreate.
-- ---------------------------------------------------------------
drop function public.register_institution(text, public.institution_type, text, double precision, double precision, text);

create function public.register_institution(
  p_name           text,
  p_type           public.institution_type,
  p_address        text,
  p_lat            double precision,
  p_lng            double precision,
  p_phone          text,
  p_contact_person text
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

  if p_contact_person is null or char_length(btrim(p_contact_person)) < 2 then
    raise exception 'Contact person name is required' using errcode = '22023';
  end if;

  if exists (select 1 from public.institutions where owner_id = v_uid) then
    raise exception 'This account has already registered an institution' using errcode = '23505';
  end if;

  -- status is not passed in: it takes the table default, 'pending'
  insert into public.institutions (owner_id, name, type, address, location, contact_phone, contact_person)
  values (
    v_uid, p_name, p_type, p_address,
    extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
    p_phone, btrim(p_contact_person)
  )
  returning id into v_id;

  insert into public.user_roles (user_id, role)
  values (v_uid, 'institution')
  on conflict do nothing;

  return v_id;
end;
$$;

revoke all on function public.register_institution(text, public.institution_type, text, double precision, double precision, text, text)
  from public, anon, authenticated;
grant execute on function public.register_institution(text, public.institution_type, text, double precision, double precision, text, text)
  to authenticated;
