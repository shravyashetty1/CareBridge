-- 005_required_documents.sql
-- CareBridge migration 005: the verification document checklist per
-- institution type, and a rule that documents must be on that checklist.
-- Depends on 002 (institutions, institution_documents).
--
-- To change the list later, write a new migration (insert/update/delete rows).

create table public.required_documents (
  institution_type public.institution_type not null,
  doc_type         text not null check (doc_type ~ '^[a-z0-9_]{2,50}$'),
  label            text not null check (char_length(label) between 2 and 120),
  required         boolean not null,
  sort_order       int not null default 0,
  primary key (institution_type, doc_type)
);

alter table public.required_documents enable row level security;

revoke all on public.required_documents from anon, authenticated;
grant select on public.required_documents to authenticated;

create policy "required_documents: signed-in users read"
  on public.required_documents
  for select
  to authenticated
  using (true);

-- No write grants or policies: the list changes only through migrations.

insert into public.required_documents (institution_type, doc_type, label, required, sort_order) values
  ('orphanage',    'jj_act_registration',       'Registration under the Juvenile Justice Act (CCI registration)', true,  1),
  ('orphanage',    'legal_entity_registration', 'Trust, society or Section 8 company registration',               true,  2),
  ('orphanage',    'ngo_darpan_id',             'NGO Darpan ID',                                                  true,  3),
  ('orphanage',    'cert_12a',                  '12A certificate',                                                false, 4),
  ('orphanage',    'cert_80g',                  '80G certificate',                                                false, 5),
  ('old_age_home', 'legal_entity_registration', 'Trust, society or Section 8 company registration',               true,  1),
  ('old_age_home', 'state_registration',        'State registration or licence',                                  false, 2);

-- ---------------------------------------------------------------
-- Documents must be on the checklist for the institution's type.
-- Replaces the insert policy from 002 (same rules, plus the checklist check).
-- ---------------------------------------------------------------
drop policy "documents: owner adds to own pending or expired institution"
  on public.institution_documents;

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
        and exists (
          select 1 from public.required_documents rd
          where rd.institution_type = i.type
            and rd.doc_type = institution_documents.doc_type
        )
    )
  );
