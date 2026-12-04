-- scripts/seed/matching_demo.sql
-- Demo data for the matching engine: gives nearby demo homes a SURPLUS that
-- fits another demo home's open NEED, so "Run matching" has pairs to suggest.
--
-- Touches only the seeded demo homes (emails ending @carebridge.test) and only
-- verified ones. Safe to run twice: a home never gets the same surplus twice.
-- Run in Supabase -> SQL Editor (cloud) or on local with psql.
--
-- For up to 8 open needs, the nearest OTHER verified demo home (that is allowed
-- that category) gets a surplus of the same item: about 60% of the quantity,
-- urgency low, and for perishable items an expiry 2 days from now, so the
-- expiry part of the score shows up in the demo.

with demo_homes as (
  select i.id, i.type, i.location
  from public.institutions i
  join auth.users u on u.id = i.owner_id
  where u.email like '%@carebridge.test'
    and i.status in ('verified_docs', 'verified_visited', 'trusted')
),
needs as (
  select p.id, p.institution_id, p.category, p.item, p.quantity, p.unit,
         c.perishable, c.applies_to,
         row_number() over (order by p.created_at, p.id) as rn
  from public.posts p
  join demo_homes h on h.id = p.institution_id
  join public.categories c on c.slug = p.category
  where p.kind = 'need' and p.status = 'open'
),
picked as (
  select n.*, g.giver_id
  from needs n
  cross join lateral (
    select h.id as giver_id
    from demo_homes h
    join public.institutions ni on ni.id = n.institution_id
    where h.id <> n.institution_id
      and (n.applies_to = 'both' or n.applies_to::text = h.type::text)
    order by extensions.st_distance(h.location, ni.location)
    limit 1
  ) g
  where n.rn <= 8
    and not exists (
      select 1 from public.posts s
      where s.institution_id = g.giver_id
        and s.kind = 'surplus'
        and s.status = 'open'
        and s.category = n.category
        and s.item = n.item
    )
)
insert into public.posts (institution_id, kind, category, item, quantity, unit, urgency, expires_at, status)
select giver_id, 'surplus', category, item,
       greatest(1, round(quantity * 0.6)), unit, 'low',
       case when perishable then now() + interval '2 days' else null end,
       'open'
from picked
returning item, quantity, unit, expires_at;
