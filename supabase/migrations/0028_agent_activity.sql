-- 0028: what a connected assistant changed (Settings > Assistant > Recent activity).
--
-- One row per MCP tool call that is not read-only: which tool, the record it named, and
-- whether it succeeded. No arguments or results are stored (they can hold CV text, letters
-- and contact notes that already live in their own tables).
--
-- Written only by the MCP endpoint, which uses the service key; the owner may read their
-- rows and nothing else.
--
-- Reversible: drop table agent_activity;

create table if not exists agent_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (user_id) on delete cascade,
  tool text not null check (char_length(tool) <= 80),
  target text check (char_length(target) <= 160),
  ok boolean not null,
  at timestamptz not null default now()
);
create index if not exists agent_activity_user on agent_activity (user_id, at desc);

alter table agent_activity enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'agent_activity' and policyname = 'read own agent activity') then
    create policy "read own agent activity" on agent_activity for select using (user_id = auth.uid());
  end if;
end $$;

revoke all on public.agent_activity from anon, authenticated;
grant select on public.agent_activity to authenticated;
