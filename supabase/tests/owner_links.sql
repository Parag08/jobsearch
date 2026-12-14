-- Migration 0034: a row may link only to rows of the same user. A second user cannot attach
-- their row to the first user's master CV, contact, project, bullet, application or session.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id) values ('3f9a8b7c-6d5e-4f30-9a1b-2c3d4e5f6a01'), ('3f9a8b7c-6d5e-4f30-9a1b-2c3d4e5f6a02');
insert into public.profiles (user_id) values ('3f9a8b7c-6d5e-4f30-9a1b-2c3d4e5f6a01'), ('3f9a8b7c-6d5e-4f30-9a1b-2c3d4e5f6a02')
  on conflict do nothing;

-- The first user's workspace.
set local role authenticated;
set local request.jwt.claim.sub = '3f9a8b7c-6d5e-4f30-9a1b-2c3d4e5f6a01';
insert into public.master_cvs (id, user_id, role_family) values ('aaaaaaaa-0000-4000-8000-000000000001', auth.uid(), 'pm');
insert into public.application_cvs (id, user_id, master_cv_id, diff) values ('aaaaaaaa-0000-4000-8000-000000000002', auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000001', '{}');
insert into public.contacts (id, user_id, name) values ('aaaaaaaa-0000-4000-8000-000000000003', auth.uid(), 'Ann');
insert into public.projects (id, user_id, name) values ('aaaaaaaa-0000-4000-8000-000000000004', auth.uid(), 'Pilot');
insert into public.bullets (id, user_id, project_id, role_family, text) values ('aaaaaaaa-0000-4000-8000-000000000005', auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000004', 'pm', 'Led it');
insert into public.applications (id, user_id, company, role, cv_id, referral_contact_id)
  values ('aaaaaaaa-0000-4000-8000-000000000006', auth.uid(), 'Acme', 'PM', 'aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000003');
insert into public.interview_full_sessions (id, user_id, application_id, session) values ('aaaaaaaa-0000-4000-8000-000000000007', auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000006', '{}');

-- The second user tries to link to it.
set local request.jwt.claim.sub = '3f9a8b7c-6d5e-4f30-9a1b-2c3d4e5f6a02';
do $$
declare
  me uuid := auth.uid();
  my_project uuid;
  my_app uuid;
begin
  insert into public.projects (user_id, name) values (me, 'Mine') returning id into my_project;
  insert into public.applications (user_id, company, role) values (me, 'Beta', 'PM') returning id into my_app;

  begin
    insert into public.application_cvs (user_id, master_cv_id, diff) values (me, 'aaaaaaaa-0000-4000-8000-000000000001', '{}');
    assert false, 'Second user attached a CV to the first user''s master CV';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.applications set cv_id = 'aaaaaaaa-0000-4000-8000-000000000002' where id = my_app;
    assert false, 'Second user pointed an application at the first user''s CV';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.applications set referral_contact_id = 'aaaaaaaa-0000-4000-8000-000000000003' where id = my_app;
    assert false, 'Second user named the first user''s contact as referral';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.interactions (user_id, contact_id, channel, summary) values (me, 'aaaaaaaa-0000-4000-8000-000000000003', 'email', 'hi');
    assert false, 'Second user logged an interaction on the first user''s contact';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.bullets (user_id, project_id, role_family, text) values (me, 'aaaaaaaa-0000-4000-8000-000000000004', 'pm', 'x');
    assert false, 'Second user added a bullet to the first user''s project';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.stories (user_id, project_id, bullet_id, result) values (me, my_project, 'aaaaaaaa-0000-4000-8000-000000000005', 'r');
    assert false, 'Second user tied a story to the first user''s bullet';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.interview_role_questions (user_id, application_id, external_ref, competency, text, look_for)
      values (me, 'aaaaaaaa-0000-4000-8000-000000000006', 'x', 'c', 't', 'l');
    assert false, 'Second user added questions to the first user''s application';
  exception when foreign_key_violation then null;
  end;

  -- Links inside one's own workspace still work.
  insert into public.stories (user_id, project_id, result) values (me, my_project, 'r');
  insert into public.interview_full_sessions (user_id, application_id, session) values (me, my_app, '{}');
end
$$;

-- The agent path uses the secret key and bypasses RLS; the keys hold there too.
reset role;
do $$
declare
  second uuid := '3f9a8b7c-6d5e-4f30-9a1b-2c3d4e5f6a02';
begin
  begin
    insert into public.interviewer_ratings (user_id, session_id, turn_index, rating) values (second, 'aaaaaaaa-0000-4000-8000-000000000007', 0, 'good');
    assert false, 'Second user rated the first user''s interview';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.application_cvs (user_id, master_cv_id, diff) values (second, 'aaaaaaaa-0000-4000-8000-000000000001', '{}');
    assert false, 'Second user attached a CV to the first user''s master CV without RLS';
  exception when foreign_key_violation then null;
  end;
end
$$;

-- On delete behaviour is kept: the first user's deletes clear or cascade only their own links.
set local role authenticated;
set local request.jwt.claim.sub = '3f9a8b7c-6d5e-4f30-9a1b-2c3d4e5f6a01';
do $$
begin
  delete from public.contacts where id = 'aaaaaaaa-0000-4000-8000-000000000003';
  delete from public.application_cvs where id = 'aaaaaaaa-0000-4000-8000-000000000002';
  assert (select referral_contact_id is null and cv_id is null and user_id = auth.uid()
          from public.applications where id = 'aaaaaaaa-0000-4000-8000-000000000006'), 'set null cleared more than the link';
  delete from public.applications where id = 'aaaaaaaa-0000-4000-8000-000000000006';
  assert not exists (select 1 from public.interview_full_sessions where id = 'aaaaaaaa-0000-4000-8000-000000000007'), 'Session not removed with its application';
end
$$;

rollback;
