-- 0029: OAuth sign-in for the MCP endpoint (ROADMAP G2).
--
-- A hosted assistant registers itself (public client, no secret), sends the user to
-- /oauth/authorize, and swaps the code it gets back for an access token. The access token is
-- an ordinary api_tokens row, so scope, expiry, rate limit, revocation and the activity log
-- all apply unchanged.
--
-- Nothing here is written directly. Three security-definer functions do the writes:
--   register_oauth_client  anyone; capped per hour, since it needs no sign-in
--   create_oauth_code      the signed-in user, for themselves, for a registered redirect URI
--   exchange_oauth_code    anyone holding the code AND the PKCE verifier; a code works once
-- oauth_clients has no user_id: a client exists before any user meets it. It holds a display
-- name and redirect URIs only, and signed-in users may read it (the consent page shows the name).

create table if not exists public.oauth_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 5),
  created_at timestamptz not null default now()
);
create index if not exists oauth_clients_created_at on public.oauth_clients (created_at);

create table if not exists public.oauth_codes (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  client_id uuid not null references public.oauth_clients (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  scope text not null check (scope in ('read', 'write')),
  expires_at timestamptz not null,
  used_at timestamptz
);

alter table public.oauth_clients enable row level security;
alter table public.oauth_codes enable row level security;

drop policy if exists "signed-in users read clients" on public.oauth_clients;
create policy "signed-in users read clients" on public.oauth_clients for select to authenticated using (true);

revoke all on public.oauth_clients from anon, authenticated;
grant select on public.oauth_clients to authenticated;
revoke all on public.oauth_codes from anon, authenticated;

create or replace function public.register_oauth_client(p_name text, p_redirect_uris text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  made uuid;
  uri text;
begin
  if not coalesce(length(p_name) between 1 and 60 and cardinality(p_redirect_uris) between 1 and 5, false) then
    return null;
  end if;
  foreach uri in array p_redirect_uris loop
    if uri is null or length(uri) not between 1 and 500 then return null; end if;
  end loop;
  -- Registration needs no sign-in, so it is capped for everyone together.
  if (select count(*) from public.oauth_clients where created_at > now() - interval '1 hour') >= 30 then
    return null;
  end if;
  insert into public.oauth_clients (name, redirect_uris) values (p_name, p_redirect_uris) returning id into made;
  return made;
end
$$;

create or replace function public.create_oauth_code(
  p_user_id uuid, p_client_id uuid, p_redirect_uri text, p_code_hash text, p_code_challenge text, p_scope text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null or p_user_id is distinct from auth.uid() then return false; end if;
  if not coalesce(p_code_hash ~ '^[0-9a-f]{64}$' and p_code_challenge ~ '^[A-Za-z0-9_-]{43}$'
                  and p_scope in ('read', 'write'), false) then
    return false;
  end if;
  if not exists (select 1 from public.oauth_clients where id = p_client_id and p_redirect_uri = any (redirect_uris)) then
    return false;
  end if;
  delete from public.oauth_codes where expires_at < now() - interval '1 day';
  insert into public.oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scope, expires_at)
  values (p_code_hash, p_client_id, p_user_id, p_redirect_uri, p_code_challenge, p_scope, now() + interval '5 minutes');
  return true;
end
$$;

-- The verifier is hashed here, not by the caller: the challenge travels in the browser, so a
-- caller who could pass it straight in would defeat PKCE.
create or replace function public.exchange_oauth_code(
  p_code_hash text, p_client_id uuid, p_redirect_uri text, p_code_verifier text, p_token_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.oauth_codes;
  client_name text;
  expires timestamptz := now() + interval '90 days';
begin
  if not coalesce(p_token_hash ~ '^[0-9a-f]{64}$' and p_code_verifier ~ '^[A-Za-z0-9._~-]{43,128}$', false) then
    return null;
  end if;
  update public.oauth_codes set used_at = now()
   where code_hash = p_code_hash and used_at is null and expires_at > now()
     and client_id = p_client_id and redirect_uri = p_redirect_uri
     and code_challenge = rtrim(translate(encode(sha256(convert_to(p_code_verifier, 'UTF8')), 'base64'), '+/', '-_'), '=')
  returning * into c;
  if not found then return null; end if;
  select name into client_name from public.oauth_clients where id = c.client_id;
  insert into public.api_tokens (user_id, name, token_hash, scope, expires_at)
  values (c.user_id, left(coalesce(client_name, 'Assistant') || ' (signed in)', 60), p_token_hash, c.scope, expires);
  return jsonb_build_object('scope', c.scope, 'expires_at', expires);
end
$$;

revoke all on function public.register_oauth_client(text, text[]) from public;
grant execute on function public.register_oauth_client(text, text[]) to anon, authenticated;
revoke all on function public.create_oauth_code(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.create_oauth_code(uuid, uuid, text, text, text, text) to authenticated;
revoke all on function public.exchange_oauth_code(text, uuid, text, text, text) from public;
grant execute on function public.exchange_oauth_code(text, uuid, text, text, text) to anon, authenticated;
