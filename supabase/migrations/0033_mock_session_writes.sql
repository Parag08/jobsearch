-- Quick mock interviews (0025) are written only through two security-definer functions.
-- The `own rows ... for all` policy let a signed-in owner PATCH `session` and `status` over the
-- REST API: rewrite earlier turns, reopen a finished interview or lift the follow-up limit.
-- Owners keep select and delete; create_mock_session opens only a fresh interview and
-- save_mock_session only appends one exchange to their running one.
-- Idempotent: functions are replaced, policies dropped and re-created, grants re-applied.

-- The stored session shape (lib/interview/mock.ts MockSessionSchema, plus no unknown keys and
-- probes only on interviewer turns, at most maxFollowUps of them).
create or replace function public.mock_session_ok(s jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  t jsonb;
  probes integer := 0;
begin
  if s is null or jsonb_typeof(s) <> 'object' then return false; end if;
  if exists (select 1 from jsonb_object_keys(s) k
             where k not in ('questionId', 'durationSeconds', 'applicationId', 'tone', 'maxFollowUps', 'status', 'turns')) then
    return false;
  end if;
  if jsonb_typeof(s -> 'questionId') is distinct from 'string' or char_length(s ->> 'questionId') not between 1 and 300 then return false; end if;
  if s ? 'applicationId' and (jsonb_typeof(s -> 'applicationId') <> 'string' or char_length(s ->> 'applicationId') not between 1 and 100) then return false; end if;
  if s ? 'durationSeconds' then
    if jsonb_typeof(s -> 'durationSeconds') <> 'number' then return false; end if;
    if (s ->> 'durationSeconds')::numeric not between 0 and 604800
       or (s ->> 'durationSeconds')::numeric <> trunc((s ->> 'durationSeconds')::numeric) then return false; end if;
  end if;
  if jsonb_typeof(s -> 'tone') is distinct from 'string' or s ->> 'tone' not in ('friendly', 'neutral', 'tough') then return false; end if;
  if jsonb_typeof(s -> 'maxFollowUps') is distinct from 'number' or (s ->> 'maxFollowUps')::numeric not in (0, 1, 2, 3, 4) then return false; end if;
  if jsonb_typeof(s -> 'status') is distinct from 'string' or s ->> 'status' not in ('running', 'done') then return false; end if;
  if jsonb_typeof(s -> 'turns') is distinct from 'array' or jsonb_array_length(s -> 'turns') not between 1 and 12 then return false; end if;
  for t in select value from jsonb_array_elements(s -> 'turns') loop
    if jsonb_typeof(t) <> 'object' then return false; end if;
    if exists (select 1 from jsonb_object_keys(t) k where k not in ('role', 'text', 'probe', 'at')) then return false; end if;
    if jsonb_typeof(t -> 'role') is distinct from 'string' or t ->> 'role' not in ('interviewer', 'candidate') then return false; end if;
    if jsonb_typeof(t -> 'text') is distinct from 'string' or char_length(t ->> 'text') > 6000 then return false; end if;
    if jsonb_typeof(t -> 'at') is distinct from 'string' or char_length(t ->> 'at') > 64 then return false; end if;
    if t ? 'probe' then
      if t ->> 'role' <> 'interviewer' or jsonb_typeof(t -> 'probe') <> 'string'
         or t ->> 'probe' not in ('numbers', 'ownership', 'result', 'specificity', 'reflection', 'depth') then return false; end if;
      probes := probes + 1;
    end if;
  end loop;
  return probes <= (s ->> 'maxFollowUps')::integer;
end
$$;

-- Opens a quick mock interview: the question asked, running, nothing else. Returns its id, or
-- null when refused (another user, or not a fresh start).
create or replace function public.create_mock_session(p_user_id uuid, p_session jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  made uuid;
begin
  if p_user_id is null or p_user_id is distinct from auth.uid() then return null; end if;
  if not public.mock_session_ok(p_session)
     or p_session ->> 'status' <> 'running'
     or p_session ? 'durationSeconds'
     or jsonb_array_length(p_session -> 'turns') <> 1
     or p_session -> 'turns' -> 0 ->> 'role' <> 'interviewer'
     or p_session -> 'turns' -> 0 ? 'probe' then
    return null;
  end if;
  insert into public.interview_mock_sessions (user_id, question_id, status, session)
  values (p_user_id, p_session ->> 'questionId', 'running', p_session)
  returning id into made;
  return made;
end
$$;

-- Advances the caller's running interview by at most one exchange (a follow-up, or the close).
-- Question, tone, follow-up limit and application never change; earlier turns are kept as they
-- were; time only grows; a finished interview is never written again. Returns the id, or null.
create or replace function public.save_mock_session(p_user_id uuid, p_id uuid, p_session jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  old jsonb;
  n integer;
begin
  if p_user_id is null or p_user_id is distinct from auth.uid() then return null; end if;
  select m.session into old from public.interview_mock_sessions m
  where m.id = p_id and m.user_id = p_user_id and m.status = 'running'
  for update;
  if old is null or not public.mock_session_ok(old) or old ->> 'status' <> 'running'
     or not public.mock_session_ok(p_session) then
    return null;
  end if;
  if p_session -> 'questionId' is distinct from old -> 'questionId'
     or p_session -> 'tone' is distinct from old -> 'tone'
     or p_session -> 'maxFollowUps' is distinct from old -> 'maxFollowUps'
     or p_session -> 'applicationId' is distinct from old -> 'applicationId' then
    return null;
  end if;
  n := jsonb_array_length(old -> 'turns');
  if jsonb_array_length(p_session -> 'turns') not between n and n + 2 then return null; end if;
  if exists (select 1 from generate_series(0, n - 1) i where p_session -> 'turns' -> i is distinct from old -> 'turns' -> i) then
    return null;
  end if;
  if old ? 'durationSeconds' and (not p_session ? 'durationSeconds'
     or (p_session ->> 'durationSeconds')::numeric < (old ->> 'durationSeconds')::numeric) then
    return null;
  end if;
  update public.interview_mock_sessions
  set session = p_session, status = p_session ->> 'status', updated_at = now()
  where id = p_id and user_id = p_user_id;
  return p_id;
end
$$;

revoke all on function public.create_mock_session(uuid, jsonb) from public, anon;
grant execute on function public.create_mock_session(uuid, jsonb) to authenticated;
revoke all on function public.save_mock_session(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_mock_session(uuid, uuid, jsonb) to authenticated;

drop policy if exists "own rows" on public.interview_mock_sessions;
drop policy if exists "read own mock sessions" on public.interview_mock_sessions;
create policy "read own mock sessions" on public.interview_mock_sessions for select using (user_id = auth.uid());
drop policy if exists "delete own mock sessions" on public.interview_mock_sessions;
create policy "delete own mock sessions" on public.interview_mock_sessions for delete using (user_id = auth.uid());

revoke all on public.interview_mock_sessions from anon, authenticated;
grant select, delete on public.interview_mock_sessions to authenticated;
