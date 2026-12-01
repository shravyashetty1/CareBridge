-- 010_public_checklist.sql
-- Lets visitors who are NOT signed in read the document checklist.
--
-- Why: the one-page Register screen shows the checklist before the account
-- exists (account + home + documents are submitted together). Until now only
-- signed-in users could read required_documents, so a new visitor saw no
-- document section at all.
--
-- Safe because the checklist is public information (document names, required
-- or optional). It holds no user data. Writing stays blocked for everyone:
-- no insert, update or delete grants are added.

grant select on public.required_documents to anon;

drop policy "required_documents: signed-in users read" on public.required_documents;

create policy "required_documents: anyone reads"
  on public.required_documents
  for select
  to anon, authenticated
  using (true);
