-- 0027: stage history for pipeline analytics (Overview › Analytics, docs/DESIGN.md section 5).
--
-- applications keeps only the current stage, so a closed application could not say whether it
-- closed after the CV, after the screen or after an interview. application_stage_events keeps
-- one row per stage change.
--
-- Written ONLY by the trigger below, on every insert and every stage change of applications,
-- whichever path made it: the app's actions, markApplied, or the MCP agent (set_stage). The
-- owner may read their rows and nothing else; the trigger function is security definer.
--
-- `at` is the application's updated_at when the change stamped one (advance() sets it to the
-- day of the move; set_stage passes the evidenced date), else now().
--
-- Backfill: what the table can honestly say about applications made before it. One
-- `backfilled` row for applying (at applied_at) and, for anything past applied, one for the
-- stage it is in now (at updated_at). A backfilled close has no from_stage: where it stopped
-- is unknown, and the analytics say so instead of guessing.
--
-- Reversible: see the commented "down" block at the end.

create table if not exists application_stage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (user_id) on delete cascade,
  application_id uuid not null references applications (id) on delete cascade,
  from_stage app_stage,
  to_stage app_stage not null,
  closed_reason closed_reason,
  at timestamptz not null default now(),
  backfilled boolean not null default false
);
create index if not exists application_stage_events_user on application_stage_events (user_id, at);
create index if not exists application_stage_events_app on application_stage_events (application_id, at);

alter table application_stage_events enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'application_stage_events' and policyname = 'read own events') then
    create policy "read own events" on application_stage_events for select using (user_id = auth.uid());
  end if;
end $$;

revoke all on public.application_stage_events from anon, authenticated;
grant select on public.application_stage_events to authenticated;

create or replace function public.record_stage_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    insert into public.application_stage_events (user_id, application_id, from_stage, to_stage, closed_reason, at)
    values (
      new.user_id,
      new.id,
      case when tg_op = 'UPDATE' then old.stage end,
      new.stage,
      new.closed_reason,
      case
        when tg_op = 'UPDATE' and new.updated_at is not distinct from old.updated_at then now()
        else coalesce(new.updated_at, now())
      end
    );
  end if;
  return new;
end
$$;

revoke all on function public.record_stage_event() from public, anon, authenticated;

drop trigger if exists applications_stage_event on applications;
create trigger applications_stage_event
  after insert or update of stage on applications
  for each row execute function public.record_stage_event();

-- Backfill once: only applications that have no history yet.
insert into application_stage_events (user_id, application_id, from_stage, to_stage, at, backfilled)
select a.user_id, a.id, null, 'applied', a.applied_at::timestamptz, true
from applications a
where a.applied_at is not null
  and not exists (select 1 from application_stage_events e where e.application_id = a.id);

insert into application_stage_events (user_id, application_id, from_stage, to_stage, closed_reason, at, backfilled)
select a.user_id, a.id, null, a.stage, a.closed_reason, a.updated_at, true
from applications a
where a.stage not in ('saved', 'applied')
  and not exists (select 1 from application_stage_events e where e.application_id = a.id and e.to_stage = a.stage);

-- down:
-- drop trigger if exists applications_stage_event on applications;
-- drop function if exists public.record_stage_event();
-- drop table if exists application_stage_events;
