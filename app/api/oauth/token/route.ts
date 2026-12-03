import { generateToken, hashToken } from "@/lib/agent/token";
import { exchangeOAuthCode } from "@/lib/db/oauth";
import { oauthJson, oauthPreflight } from "@/lib/oauth/http";
import { parseTokenRequest } from "@/lib/oauth/protocol";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8 * 1024;

/**
 * The code exchange. The database checks the code, client, redirect URI and PKCE verifier in
 * one statement and stores only the hash of the token returned here (migration 0029).
 */
export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return oauthJson({ error: "invalid_request" }, 413);
  const r = parseTokenRequest(new URLSearchParams(raw));
  if (!r.ok) return oauthJson({ error: r.error, error_description: r.description }, 400);
  const token = generateToken();
  const made = await exchangeOAuthCode({
    codeHash: hashToken(r.code), clientId: r.clientId, redirectUri: r.redirectUri, verifier: r.verifier, tokenHash: hashToken(token),
  });
  if (!made) return oauthJson({ error: "invalid_grant", error_description: "The code is wrong, used or expired." }, 400);
  const expiresIn = Math.max(0, Math.floor((Date.parse(made.expiresAt) - Date.now()) / 1000));
  return oauthJson({ access_token: token, token_type: "Bearer", expires_in: expiresIn, scope: made.scope }, 200, { Pragma: "no-cache" });
}

export const OPTIONS = oauthPreflight;
