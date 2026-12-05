-- Sample suggestions for building the Suggested matches page. LOCAL only.
with pairs as (
  select s.id as s_id, n.id as n_id
  from public.posts s
  join public.categories cs on cs.slug = s.category
  join public.posts n on n.kind = 'need' and n.status = 'open'
                     and n.institution_id <> s.institution_id
  join public.categories cn on cn.slug = n.category
  where s.kind = 'surplus' and s.status = 'open'
    and coalesce(cs.parent_slug, cs.slug) = coalesce(cn.parent_slug, cn.slug)
  limit 5
)
select public.save_matches(jsonb_agg(jsonb_build_object(
  'surplus_post_id', s_id, 'need_post_id', n_id,
  'score', 75, 'reason', 'Sample match for testing the page')))
from pairs;
