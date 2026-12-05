import "server-only";
import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabase, readSupabaseEnv } from "./supabase";
import type { OAuthScope } from "../oauth/protocol";

/**
 * The database side of OAuth for MCP (migrations 0029, 0032). Every write is a security-definer
 * function. The code exchange runs with the publishable key and no session, and a code is made
 * as the signed-in user. Registration is the one exception: register_oauth_client is granted to
 * service_role only (0032), so that this route is its only caller and the per-address limit
 * cannot be skipped. registerOAuthClient is the only use of the secret key here, and it makes
 * that single RPC call.
 */

function anonClient() {
  const env = readSupabaseEnv();
  return env ? createClient(env.url, env.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

/**
 * The new client's id; null when refused (the address's or the overall hourly limit, or a
 * redirect URI the database refuses) or not configured. `bucket` is
 * lib/oauth/protocol.ts#registrationBucket of the client address; only a keyed hash of it is stored.
 */
export async function registerOAuthClient(name: string, redirectUris: string[], bucket: string): Promise<string | null> {
  const env = readSupabaseEnv();
  const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env || !secret) return null;
  const db = createClient(env.url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const addressHash = createHmac("sha256", secret).update(`oauth-register:${bucket}`).digest("hex");
  const { data, error } = await db.rpc("register_oauth_client", {
    p_name: name, p_redirect_uris: redirectUris, p_address_hash: addressHash,
  });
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
