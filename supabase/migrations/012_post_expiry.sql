-- 012_post_expiry.sql
-- Automatic expiry: posts whose expiry date has passed become 'expired'.
--
-- Before this, expired posts were already hidden everywhere it matters
-- (Browse, matching, pledging, accepting a match all check expires_at), but
-- their status stayed 'open', so a home's My posts still said "Open" for food
-- that had gone off. Now a scheduled job marks them 'expired' every 15 minutes.
--
-- Rules:
--   * Only 'open' and 'draft' posts change. Matched and closed posts keep their status.
--   * Needs with a passed "needed by" date expire too (Browse already hid them).
--   * Pledges already in progress are not touched: a delivery that is on its
--     way can still be marked delivered and confirmed.
--   * App users still can't set or undo 'expired' (rule from migration 006):
--     to post again, the home creates a new post.

create function public.expire_posts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.posts
     set status = 'expired'
   where status in ('open', 'draft')
     and expires_at is not null
     and expires_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Only the scheduler (postgres) and server-side code may run it.
revoke all on function public.expire_posts() from public, anon, authenticated;
grant execute on function public.expire_posts() to service_role;

-- The scheduler: pg_cron, built into Supabase.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;

-- Every 15 minutes. Scheduling the same name again just updates the job,
-- so rebuilding the database never creates a second copy.
select cron.schedule('expire-posts', '*/15 * * * *', 'select public.expire_posts()');

-- Catch up straight away on anything that has already expired.
select public.expire_posts();
