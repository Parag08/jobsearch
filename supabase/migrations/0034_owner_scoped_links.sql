-- A row may point only at another row of the same user. Single-column foreign keys between
-- user-owned tables checked only that the target id existed, and Postgres checks foreign keys
-- without RLS, so a tenant could link their row to another tenant's (an existence oracle, and a
-- cascade or a blocked delete on the victim's side). Each such key becomes
-- (user_id, x_id) references t (user_id, id), the sourcing_company_fk pattern, keeping its
-- on delete behaviour (`set null (x_id)` clears only the link, never user_id; needs Postgres 15+).
--
-- Idempotent and safe on live data: each new key is added NOT VALID (it checks every new or
-- changed link at once), the old key is dropped, and the existing rows are then validated. If a
-- cross-tenant link already exists, validation fails with a WARNING naming the key and the key
-- stays NOT VALID until the row is fixed; the next run validates it again.
-- Find such rows first with:  select * from public.<table> c join public.<ref> r on r.id = c.<x_id> where r.user_id <> c.user_id;

do $$
declare
  t text;
begin
  if current_setting('server_version_num')::integer < 150000 then
    raise exception 'owner-scoped links need Postgres 15+ (on delete set null (column))';
  end if;
  foreach t in array array['sectors', 'projects', 'bullets', 'master_cvs', 'application_cvs', 'applications', 'contacts', 'interview_full_sessions'] loop
    if not exists (select 1 from pg_constraint where conrelid = format('public.%I', t)::regclass and conname = t || '_user_id_id_key') then
      execute format('alter table public.%I add constraint %I unique (user_id, id)', t, t || '_user_id_id_key');
    end if;
  end loop;
end $$;

do $$
declare
  link record;
  old_fk record;
  fk text;
begin
  for link in
    select * from (values
      ('bullets', 'project_id', 'projects', 'on delete cascade'),
      ('application_cvs', 'master_cv_id', 'master_cvs', ''),
      ('applications', 'sector_id', 'sectors', 'on delete set null (sector_id)'),
      ('applications', 'cv_id', 'application_cvs', 'on delete set null (cv_id)'),
      ('applications', 'referral_contact_id', 'contacts', 'on delete set null (referral_contact_id)'),
      ('interactions', 'contact_id', 'contacts', 'on delete cascade'),
      ('stories', 'project_id', 'projects', 'on delete cascade'),
      ('stories', 'bullet_id', 'bullets', 'on delete set null (bullet_id)'),
      ('interview_role_questions', 'application_id', 'applications', 'on delete cascade'),
      ('interview_full_sessions', 'application_id', 'applications', 'on delete cascade'),
      ('interviewer_ratings', 'session_id', 'interview_full_sessions', 'on delete cascade'),
      ('application_stage_events', 'application_id', 'applications', 'on delete cascade'),
      ('application_outcomes', 'application_id', 'applications', 'on delete cascade')
    ) as l (tbl, col, ref, on_delete)
  loop
    fk := link.tbl || '_' || link.col || '_owner_fk';
    if not exists (select 1 from pg_constraint where conrelid = format('public.%I', link.tbl)::regclass and conname = fk) then
      execute format('alter table public.%I add constraint %I foreign key (user_id, %I) references public.%I (user_id, id) %s not valid',
        link.tbl, fk, link.col, link.ref, link.on_delete);
    end if;
    -- The old single-column key, whatever it was named.
    for old_fk in
      select c.conname from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.conrelid = format('public.%I', link.tbl)::regclass
        and c.confrelid = format('public.%I', link.ref)::regclass
        and array_length(c.conkey, 1) = 1 and a.attname = link.col
    loop
      execute format('alter table public.%I drop constraint %I', link.tbl, old_fk.conname);
    end loop;
    if exists (select 1 from pg_constraint where conrelid = format('public.%I', link.tbl)::regclass and conname = fk and not convalidated) then
      begin
        execute format('alter table public.%I validate constraint %I', link.tbl, fk);
      exception when foreign_key_violation then
        raise warning '%.% links to another user''s % row; % stays NOT VALID until that row is fixed', link.tbl, link.col, link.ref, fk;
      end;
    end if;
    -- Deletes on the referenced side look rows up by (user_id, x_id); add an index unless one already leads with it.
    if not exists (
      select 1 from pg_index i
      where i.indrelid = format('public.%I', link.tbl)::regclass
        and i.indkey[0] = (select attnum from pg_attribute where attrelid = i.indrelid and attname = 'user_id')
        and i.indkey[1] = (select attnum from pg_attribute where attrelid = i.indrelid and attname = link.col)
    ) then
      execute format('create index if not exists %I on public.%I (user_id, %I)', link.tbl || '_' || link.col || '_owner', link.tbl, link.col);
    end if;
  end loop;
end $$;
