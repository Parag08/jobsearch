-- Migration 0033: an owner cannot write interview_mock_sessions over the API; the app opens and
-- advances interviews only through create_mock_session / save_mock_session.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id) values ('7c1e2d3a-4b5c-4d6e-8f70-0a1b2c3d4e01'), ('7c1e2d3a-4b5c-4d6e-8f70-0a1b2c3d4e02');
insert into public.profiles (user_id) values ('7c1e2d3a-4b5c-4d6e-8f70-0a1b2c3d4e01'), ('7c1e2d3a-4b5c-4d6e-8f70-0a1b2c3d4e02')
  on conflict do nothing;
set local role authenticated;
set local request.jwt.claim.sub = '7c1e2d3a-4b5c-4d6e-8f70-0a1b2c3d4e01';

do $$
declare
  owner_id uuid := '7c1e2d3a-4b5c-4d6e-8f70-0a1b2c3d4e01';
  other_id uuid := '7c1e2d3a-4b5c-4d6e-8f70-0a1b2c3d4e02';
  q jsonb := '{"role": "interviewer", "text": "Tell me about a time.", "at": "2026-12-14T00:00:00.000Z"}';
  fresh jsonb := jsonb_build_object('questionId', 'q1', 'tone', 'neutral', 'maxFollowUps', 1, 'status', 'running', 'turns', jsonb_build_array(q));
  turn jsonb;
  closed jsonb;
  sid uuid;
begin
  -- The app still creates and advances an interview.
  assert public.create_mock_session(other_id, fresh) is null, 'Session made for another user';
  assert public.create_mock_session(owner_id, fresh || '{"status": "done"}') is null, 'Session made already finished';
  assert public.create_mock_session(owner_id, fresh || '{"extra": 1}') is null, 'Session made with an unknown key';
  sid := public.create_mock_session(owner_id, fresh);
  assert sid is not null, 'Owner could not start an interview';

  turn := fresh || jsonb_build_object('turns', (fresh -> 'turns') || jsonb_build_array(
    '{"role": "candidate", "text": "I led it.", "at": "2026-12-14T00:01:00.000Z"}'::jsonb,
    '{"role": "interviewer", "text": "What changed?", "probe": "result", "at": "2026-12-14T00:01:00.000Z"}'::jsonb));
  assert public.save_mock_session(owner_id, sid, turn || '{"maxFollowUps": 4}') is null, 'Follow-up limit raised';
  assert public.save_mock_session(owner_id, sid, jsonb_set(turn, '{turns,0,text}', '"An easier question."')) is null, 'Earlier turn rewritten';
  assert public.save_mock_session(other_id, sid, turn) is null, 'Another user advanced the interview';
  assert public.save_mock_session(owner_id, sid, turn) = sid, 'Owner could not advance the interview';
  assert public.save_mock_session(owner_id, sid, jsonb_set(turn, '{turns}', (turn -> 'turns') || jsonb_build_array(
    '{"role": "candidate", "text": "More.", "at": "x"}'::jsonb, '{"role": "interviewer", "text": "Why?", "probe": "depth", "at": "x"}'::jsonb))) is null,
    'Second follow-up past a limit of one';

  closed := turn || jsonb_build_object('status', 'done', 'durationSeconds', 90, 'turns', (turn -> 'turns') || jsonb_build_array(
    '{"role": "candidate", "text": "It shipped.", "at": "2026-12-14T00:02:00.000Z"}'::jsonb,
    '{"role": "interviewer", "text": "Thank you.", "at": "2026-12-14T00:02:00.000Z"}'::jsonb));
  assert public.save_mock_session(owner_id, sid, closed) = sid, 'Owner could not finish the interview';
  assert public.save_mock_session(owner_id, sid, closed || '{"status": "running"}') is null, 'Finished interview reopened';
  assert (select m.status from public.interview_mock_sessions m where m.id = sid) = 'done', 'Interview not stored as finished';

  -- The owner cannot PATCH status or session, or insert rows, directly.
  begin
    update public.interview_mock_sessions set status = 'running' where interview_mock_sessions.id = sid;
    assert false, 'Owner rewrote the status of their own interview';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.interview_mock_sessions set session = fresh where interview_mock_sessions.id = sid;
    assert false, 'Owner rewrote the transcript of their own interview';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.interview_mock_sessions (user_id, question_id, session) values (owner_id, 'q1', closed);
    assert false, 'Owner inserted a session directly';
  exception when insufficient_privilege then null;
  end;

  -- Owners still read and delete their own.
  assert (select count(*) from public.interview_mock_sessions) = 1, 'Owner cannot read their interview';
  delete from public.interview_mock_sessions m where m.id = sid;
  assert (select count(*) from public.interview_mock_sessions) = 0, 'Owner cannot delete their interview';
end
$$;

rollback;
