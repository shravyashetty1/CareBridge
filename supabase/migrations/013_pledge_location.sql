-- supabase/migrations/013_pledge_location.sql
-- get_pledge_contact() also returns the home's map pin (lat, lng), so the
-- donor's Pledge status page can show a map and "Get directions".
--
-- Same rule as 007: only the person who made the pledge, and only while it
-- is active (not cancelled). Nobody else can read a home's exact location.
-- The return type changes, so the function is dropped and created again.

drop function public.get_pledge_contact(uuid);

create function public.get_pledge_contact(p_pledge_id uuid)
returns table (
  institution_name text,
  contact_person   text,
  contact_phone    text,
  address          text,
  lat              double precision,
  lng              double precision
)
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
  select i.name,
         i.contact_person,
         i.contact_phone,
         i.address,
         extensions.st_y(i.location::extensions.geometry),
         extensions.st_x(i.location::extensions.geometry)
    from public.pledges pl
    join public.institutions i on i.id = pl.receiving_institution_id
   where pl.id = p_pledge_id;
end;
$$;

revoke all on function public.get_pledge_contact(uuid) from public, anon, authenticated;
grant execute on function public.get_pledge_contact(uuid) to authenticated;
