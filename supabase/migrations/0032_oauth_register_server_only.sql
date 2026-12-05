-- 0032: OAuth client registration from the route only, limited per client address.
--
-- 0029 granted register_oauth_client to anon with one cap of 30 an hour for everyone together,
-- so anyone holding the publishable key could call it straight through the Supabase API, skip
-- the route's checks, and use up the cap for every other assistant. Now:
--   * only service_role may call it, so POST /api/oauth/register (lib/db/oauth.ts) is the only
--     caller; it passes a keyed hash of the client address the platform reports;
--   * each address may register 10 clients an hour; 300 an hour for everyone together remains
--     as a ceiling on table growth;
--   * the redirect URI rules of lib/oauth/protocol.ts#registrableRedirect are repeated here.

alter table public.oauth_clients add column if not exists registered_by text
  check (registered_by ~ '^[0-9a-f]{64}$');
create index if not exists oauth_clients_registered_by on public.oauth_clients (registered_by, created_at);

-- Signed-in users read a client for the consent screen; registered_by is not theirs to see.
revoke select on public.oauth_clients from authenticated;
grant select (id, name, redirect_uris, created_at) on public.oauth_clients to authenticated;

-- https anywhere, http on loopback only, or an app's own scheme. No fragment, no credentials, no
-- whitespace or control characters. Stricter than a URL parser where the two differ.
create or replace function public.oauth_redirect_ok(p_uri text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  scheme text;
  authority text;
begin
  if p_uri is null or length(p_uri) not between 1 and 500 then return false; end if;
  if p_uri ~ '[[:space:][:cntrl:]#\\]' then return false; end if;
  scheme := lower(substring(p_uri from '^([A-Za-z][A-Za-z0-9+.-]*):'));
  if scheme is null then return false; end if;
  authority := substring(p_uri from '^[A-Za-z][A-Za-z0-9+.-]*://([^/?]*)');
  if authority is not null and position('@' in authority) > 0 then return false; end if;
  if scheme = 'https' then return coalesce(length(authority) > 0, false); end if;
  if scheme = 'http' then return coalesce(authority ~* '^(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?$', false); end if;
  return scheme not in ('javascript', 'data', 'file', 'vbscript', 'blob', 'about', 'ws', 'wss', 'ftp');
end
$$;

revoke all on function public.oauth_redirect_ok(text) from public, anon, authenticated;

drop function if exists public.register_oauth_client(text, text[]);

create or replace function public.register_oauth_client(p_name text, p_redirect_uris text[], p_address_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  made uuid;
  uri text;
begin
  if not coalesce(p_address_hash ~ '^[0-9a-f]{64}$', false) then return null; end if;
  if not coalesce(length(p_name) between 1 and 60 and cardinality(p_redirect_uris) between 1 and 5, false) then
    return null;
  end if;
  foreach uri in array p_redirect_uris loop
    if not public.oauth_redirect_ok(uri) then return null; end if;
  end loop;
  -- One registration at a time, so that concurrent calls cannot both pass the counts below.
  perform pg_advisory_xact_lock(hashtextextended('public.register_oauth_client', 0));
  if (select count(*) from public.oauth_clients
       where registered_by = p_address_hash and created_at > now() - interval '1 hour') >= 10 then
    return null;
  end if;
  if (select count(*) from public.oauth_clients where created_at > now() - interval '1 hour') >= 300 then
    return null;
  end if;
  insert into public.oauth_clients (name, redirect_uris, registered_by)
  values (p_name, p_redirect_uris, p_address_hash) returning id into made;
  return made;
end
$$;

revoke all on function public.register_oauth_client(text, text[], text) from public, anon, authenticated;
grant execute on function public.register_oauth_client(text, text[], text) to service_role;
