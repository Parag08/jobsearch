/**
 * OAuth 2.1 for the MCP endpoint (ROADMAP G2), so a hosted assistant can connect by signing in
 * instead of a pasted key. Public clients only: dynamic registration, authorization code with
 * S256 PKCE, no client secrets, no refresh tokens. The access token is an ordinary assistant
 * key (`api_tokens`), so scope, expiry, rate limit, revocation and the activity log all apply.
 * This file is the pure part; the database side is migration 0029 and lib/db/oauth.ts.
 */

export const OAUTH = {
  codeTtlSec: 300,
  tokenDays: 90,
  maxRedirects: 5,
  maxRedirectChars: 500,
  maxNameChars: 60,
  maxStateChars: 500,
} as const;

export type OAuthScope = "read" | "write";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** RFC 7636: 43 to 128 unreserved characters. An S256 challenge is always 43. */
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9\-_]{43}$/;

export function resourceMetadata(origin: string) {
  return {
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    scopes_supported: ["read", "write"],
    bearer_methods_supported: ["header"],
  };
}

export function serverMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["read", "write"],
  };
}

/** The 401 header that tells an MCP client where to start. */
export function wwwAuthenticate(origin: string): string {
  return `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const LOOPBACK_AS_WRITTEN = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
const REFUSED_SCHEMES = new Set(["http:", "javascript:", "data:", "file:", "vbscript:", "blob:", "about:", "ws:", "wss:", "ftp:"]);

/** https anywhere, http on loopback only, or an app's own scheme (RFC 8252). No fragment, no credentials. */
export function validRedirect(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > OAUTH.maxRedirectChars) return false;
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return LOOPBACK.has(u.hostname);
  return !REFUSED_SCHEMES.has(u.protocol);
}

/**
 * What a new client may register: validRedirect, and also no whitespace, control characters,
 * backslashes or empty fragment, with the authority judged as written rather than as the parser
 * rewrites it (127.1 -> 127.0.0.1). Migration 0032 (`oauth_redirect_ok`) applies the same rules to
 * the text, so the two agree. Sign-in and the code exchange keep validRedirect, so a client
 * registered before 0032 still works; they also require an exact registered match.
 */
export function registrableRedirect(uri: unknown): uri is string {
  if (!validRedirect(uri) || /[\s\u0000-\u001f\u007f#\\]/.test(uri)) return false;
  const authority = /^[a-z][a-z0-9+.-]*:\/\/([^/?]*)/i.exec(uri)?.[1];
  if (/^https:/i.test(uri)) return !!authority;
  if (/^http:/i.test(uri)) return LOOPBACK_AS_WRITTEN.test(authority ?? "");
  return true;
}

/**
 * The address registrations are counted under (10 an hour each, migration 0032): an IPv4
 * address as it is, an IPv6 address by its /48. Cloud hosts and home lines are routinely handed a
 * /56 or /48, so a /64 bucket would give one host hundreds of buckets to fill the shared cap with.
 */
export function registrationBucket(address: string): string {
  const a = address.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (!a.includes(":")) return a || "unknown";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return mapped[1];
  const [head, tail] = a.split("::", 2);
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return `${groups.slice(0, 3).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/48`;
}

type Refused = { ok: false; error: string; description: string };
const refuse = (error: string, description: string): Refused => ({ ok: false, error, description });

export function parseRegistration(body: unknown): { ok: true; name: string; redirectUris: string[] } | Refused {
  if (!body || typeof body !== "object") return refuse("invalid_client_metadata", "Send a JSON object.");
  const b = body as Record<string, unknown>;
  const method = b.token_endpoint_auth_method;
  if (method !== undefined && method !== "none") return refuse("invalid_client_metadata", "Only public clients (token_endpoint_auth_method none) are supported.");
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > OAUTH.maxRedirects || !uris.every(registrableRedirect)) {
    return refuse("invalid_redirect_uri", `Send 1 to ${OAUTH.maxRedirects} redirect URIs: https, http on localhost, or an app scheme.`);
  }
  const name = (typeof b.client_name === "string" ? b.client_name : "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, OAUTH.maxNameChars).trim();
  return { ok: true, name: name || "Assistant", redirectUris: [...new Set(uris)] };
}

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | undefined;
  scope: string | undefined;
}

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * The shape of an authorize request. Whether the redirect URI belongs to the client is checked
 * against the registered client afterwards; until both hold, nothing may redirect anywhere.
 */
export function parseAuthorize(p: Params): ({ ok: true } & AuthorizeRequest) | { ok: false; reason: string } {
  const bad = (reason: string) => ({ ok: false as const, reason });
  const clientId = first(p.client_id) ?? "";
  const redirectUri = first(p.redirect_uri) ?? "";
  const codeChallenge = first(p.code_challenge) ?? "";
  const state = first(p.state);
  if (!UUID.test(clientId)) return bad("This sign-in link has no valid client.");
  if (!validRedirect(redirectUri)) return bad("This sign-in link has no valid return address.");
  if (first(p.response_type) !== "code") return bad("This sign-in link asks for something other than a code.");
  if (first(p.code_challenge_method) !== "S256" || !CHALLENGE.test(codeChallenge)) return bad("This sign-in link is missing its S256 PKCE challenge.");
  if (state !== undefined && state.length > OAUTH.maxStateChars) return bad("This sign-in link's state is too long.");
  return { ok: true, clientId, redirectUri, codeChallenge, state, scope: first(p.scope) };
}

/** Write only when the client asked for it (or asked for nothing in particular) and the user chose it. */
export function grantedScope(requested: string | undefined, choice: unknown): OAuthScope {
  const asked = requested === undefined || requested.trim() === "" || requested.split(/\s+/).includes("write");
  return asked && choice === "write" ? "write" : "read";
}

export function authorizeRedirect(redirectUri: string, params: { code?: string; state?: string; error?: string }): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}

export function parseTokenRequest(
  form: URLSearchParams,
): { ok: true; code: string; clientId: string; redirectUri: string; verifier: string } | Refused {
  if (form.get("grant_type") !== "authorization_code") return refuse("unsupported_grant_type", "Only authorization_code is supported.");
  const code = form.get("code") ?? "";
  const clientId = form.get("client_id") ?? "";
  const redirectUri = form.get("redirect_uri") ?? "";
  const verifier = form.get("code_verifier") ?? "";
  if (!code || code.length > 200 || !UUID.test(clientId) || !validRedirect(redirectUri) || !VERIFIER.test(verifier)) {
    return refuse("invalid_request", "code, client_id, redirect_uri and code_verifier are required.");
  }
  return { ok: true, code, clientId, redirectUri, verifier };
}
