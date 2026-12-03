import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabase, readSupabaseEnv } from "./supabase";
import type { OAuthScope } from "../oauth/protocol";

/**
 * The database side of OAuth for MCP (migration 0029). Every write is a security-definer
 * function, so none of this needs the secret key: registration and the code exchange run with
 * the publishable key and no session, and a code is made as the signed-in user.
 */

function anonClient() {
  const env = readSupabaseEnv();
  return env ? createClient(env.url, env.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

/** The new client's id; null when refused (the hourly cap) or not configured. */
export async function registerOAuthClient(name: string, redirectUris: string[]): Promise<string | null> {
  const db = anonClient();
  if (!db) return null;
  const { data, error } = await db.rpc("register_oauth_client", { p_name: name, p_redirect_uris: redirectUris });
  return error || typeof data !== "string" ? null : data;
}

export interface OAuthClient {
  id: string;
  name: string;
  redirectUris: string[];
}

/** Read as the signed-in user (the consent page). */
export async function getOAuthClient(id: string): Promise<OAuthClient | null> {
  const env = readSupabaseEnv();
  if (!env) return null;
  const db = await createServerSupabase(env);
  const { data, error } = await db.from("oauth_clients").select("id,name,redirect_uris").eq("id", id).maybeSingle();
  if (error || !data) return null;
  return { id: data.id, name: data.name, redirectUris: data.redirect_uris ?? [] };
}

/** Store a code for the signed-in user. False when the database refuses (not this user, redirect not registered). */
export async function createOAuthCode(a: {
  userId: string; clientId: string; redirectUri: string; codeHash: string; codeChallenge: string; scope: OAuthScope;
}): Promise<boolean> {
  const env = readSupabaseEnv();
  if (!env) return false;
  const db = await createServerSupabase(env);
  const { data, error } = await db.rpc("create_oauth_code", {
    p_user_id: a.userId, p_client_id: a.clientId, p_redirect_uri: a.redirectUri,
    p_code_hash: a.codeHash, p_code_challenge: a.codeChallenge, p_scope: a.scope,
  });
  return !error && data === true;
}

/** Swap a code for a stored access-token hash. Null when the code, client, redirect or verifier is wrong, used or late. */
export async function exchangeOAuthCode(a: {
  codeHash: string; clientId: string; redirectUri: string; verifier: string; tokenHash: string;
}): Promise<{ scope: OAuthScope; expiresAt: string } | null> {
  const db = anonClient();
  if (!db) return null;
  const { data, error } = await db.rpc("exchange_oauth_code", {
    p_code_hash: a.codeHash, p_client_id: a.clientId, p_redirect_uri: a.redirectUri,
    p_code_verifier: a.verifier, p_token_hash: a.tokenHash,
  });
  const d = data as { scope?: unknown; expires_at?: unknown } | null;
  if (error || !d || typeof d.expires_at !== "string") return null;
  return { scope: d.scope === "write" ? "write" : "read", expiresAt: d.expires_at };
}
