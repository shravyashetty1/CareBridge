-- 003_audit.sql
-- CareBridge migration 003: append-only audit log of institution status changes.
-- Depends on 001 (user_roles) and 002 (institutions, is_admin).
--
-- What gets logged:
--   * an institution being created (old_value NULL -> 'pending')
--   * every change of institutions.status (e.g. pending -> verified_docs)
-- Who can do what:
--   * nobody writes audit_log directly; only the trigger below inserts rows
--   * admins can read it; owners and donors cannot
--   * nobody can update or delete a row, not even postgres (append-only trigger)
--
-- Later admin functions (approve_documents, reject_institution, ...) record a
-- reason by calling, before they change the status:
--   perform set_config('carebridge.audit_reason', p_reason, true);

-- ---------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  row_id      uuid not null,          -- no foreign key on purpose: history must survive deletes
  field       text not null,
  old_value   text,
  new_value   text,
  changed_by  uuid,                   -- auth.uid() of the person; NULL when changed by hand in SQL
  actor_role  text,                   -- 'authenticated' from the app, 'postgres' when done by hand
  reason      text check (char_length(reason) <= 1000),
  changed_at  timestamptz not null default now()
);

create index audit_log_row_idx on public.audit_log (row_id, changed_at);

alter table public.audit_log enable row level security;

revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

create policy "audit_log: admins read"
  on public.audit_log
  for select
  to authenticated
  using ((select public.is_admin()));

-- No insert, update or delete grants or policies for anyone in the app.

-- ---------------------------------------------------------------
-- Append-only guard: blocks UPDATE and DELETE even for postgres
-- ---------------------------------------------------------------
create function public.audit_log_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only: rows cannot be changed or deleted'
    using errcode = '42501';
end;
$$;

revoke all on function public.audit_log_is_append_only() from public, anon, authenticated;

create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function public.audit_log_is_append_only();

-- ---------------------------------------------------------------
-- Trigger on institutions: write a row on create and on status change
-- ---------------------------------------------------------------
create function public.log_institution_status_change()
returns trigger
language plpgsql
security definer          -- so the insert works even though users cannot write audit_log
set search_path = ''
as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  insert into public.audit_log
    (table_name, row_id, field, old_value, new_value, changed_by, actor_role, reason)
  values (
    'institutions',
    new.id,
    'status',
    case when tg_op = 'UPDATE' then old.status::text end,
    new.status::text,
    (select auth.uid()),
    coalesce(v_claims ->> 'role', session_user::text),
    case when tg_op = 'UPDATE'
         then nullif(current_setting('carebridge.audit_reason', true), '')
    end
  );
  return null;  -- AFTER trigger: return value is ignored
end;
$$;

revoke all on function public.log_institution_status_change() from public, anon, authenticated;

create trigger institutions_audit_insert
  after insert on public.institutions
  for each row execute function public.log_institution_status_change();

create trigger institutions_audit_status
  after update of status on public.institutions
  for each row
  when (old.status is distinct from new.status)
  execute function public.log_institution_status_change();
