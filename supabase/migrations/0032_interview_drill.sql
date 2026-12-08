-- 0032: the daily speaking drill (docs/DRILL.md).
--
-- interview_drill_attempts: one row per spoken answer that was checked, dated by the user's own
-- day so a lesson, a streak and XP line up with their clock. Hand-made (spoken), not regenerable.
-- interview_drill_reviews: the feedback shown when a stage of one day's lesson is finished.
-- Owner-only through RLS.
--
-- Reversible: drop table interview_drill_reviews; drop table interview_drill_attempts;

create table if not exists interview_drill_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (user_id) on delete cascade,
  day date not null,
  stage text not null check (stage in ('headline', 'probe', 'story', 'scenario')),
  question_id text not null check (char_length(question_id) between 1 and 200),
  question text not null check (char_length(question) between 1 and 2000),
  attempt smallint not null check (attempt between 1 and 50),
  transcript text not null check (char_length(transcript) between 1 and 8000),
  seconds integer check (seconds is null or seconds between 0 and 3600),
  words integer not null default 0,
  fillers integer not null default 0,
  checks jsonb not null default '[]',
  score smallint not null check (score between 1 and 5),
  fix text not null default '' check (char_length(fix) <= 400),
  rewrite text check (rewrite is null or char_length(rewrite) <= 3000),
  progress text not null default '' check (char_length(progress) <= 400),
  xp integer not null default 0 check (xp between 0 and 100),
  model text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists interview_drill_attempts_user_day on interview_drill_attempts (user_id, day desc, created_at);

create table if not exists interview_drill_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (user_id) on delete cascade,
  day date not null,
  stage text not null check (stage in ('headline', 'probe', 'story', 'scenario')),
  review jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, day, stage)
);

alter table interview_drill_attempts enable row level security;
alter table interview_drill_reviews enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'interview_drill_attempts' and policyname = 'own rows') then
    create policy "own rows" on interview_drill_attempts for all using (user_id = auth.uid()) with check (user_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'interview_drill_reviews' and policyname = 'own rows') then
    create policy "own rows" on interview_drill_reviews for all using (user_id = auth.uid()) with check (user_id = auth.uid());
  end if;
end $$;
