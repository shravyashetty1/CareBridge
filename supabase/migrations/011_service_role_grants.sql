-- 011_service_role_grants.sql
-- Gives the service_role (server-side scripts and Edge Functions only) the
-- table access that local Supabase grants automatically but our cloud
-- project does not.
--
-- Why: the seed script and the run-matching Edge Function use the
-- service_role key. On the cloud project, tables created by our migrations
-- had no grants for service_role, so they failed with
-- "permission denied for table institutions".
--
-- Safe because: the service_role key never leaves the server (never in the
-- frontend, the repo or a chat). App users (anon, authenticated) are not
-- touched by this migration; RLS still applies to them.
--
-- Exception: audit_log stays append-only and trigger-written. service_role
-- may read it but not write it, so nobody can fake history.

grant usage on schema public to service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Tables added by later migrations get the same access.
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to service_role;

-- History is written only by the trigger, never directly.
revoke insert, update, delete on public.audit_log from service_role;
