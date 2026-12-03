-- 0030: what happened to a closed application (roadmap V1, docs/DESIGN.md section 7 Q7).
--
-- applications says only that it closed and why. application_outcomes adds what the user knows:
-- the stage it reached, who ended it, and their own notes. One row per application, typed by
-- the user and not regenerable. Owner-only through RLS; the application must be the owner's.
--
-- Reversible: drop table application_outcomes;

create table if not exists application_outcomes (
  application_id uuid primary key references applications (id) on delete cascade,
  user_id uuid not null references profiles (user_id) on delete cascade,
  reached_stage app_stage check (reached_stage is distinct from 'closed'),
  closed_by text not null check (closed_by in ('me', 'them', 'nobody')),
  notes text not null default '' check (length(notes) <= 2000),
  updated_at timestamptz not null default now()
);
create index if not exists application_outcomes_user on application_outcomes (user_id);

alter table application_outcomes enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'application_outcomes' and policyname = 'own rows') then
    create policy "own rows" on application_outcomes for all
      using (user_id = auth.uid())
      with check (
        user_id = auth.uid()
        and exists (select 1 from applications a where a.id = application_id and a.user_id = auth.uid())
      );
  end if;
end $$;
