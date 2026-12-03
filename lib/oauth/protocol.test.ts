import { describe, it, expect } from "vitest";
import {
  authorizeRedirect, grantedScope, parseAuthorize, parseRegistration, parseTokenRequest,
  resourceMetadata, serverMetadata, validRedirect, wwwAuthenticate,
} from "./protocol";

const O = "https://jobs.example";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const VERIFIER = "dBjFtJeBk_XoeBk_XoeBkXoeBkXoeBkXoeBkXoeBkXoeBk";
const CLIENT = "0b0e1c3a-5a55-4a1e-9c39-3f2b8f6f2b11";

describe("metadata", () => {
  it("points a client from the MCP endpoint to this app as its authorization server", () => {
    expect(resourceMetadata(O)).toMatchObject({ resource: `${O}/api/mcp`, authorization_servers: [O] });
    const m = serverMetadata(O);
    expect(m.issuer).toBe(O);
    expect(m.authorization_endpoint).toBe(`${O}/oauth/authorize`);
    expect(m.token_endpoint).toBe(`${O}/api/oauth/token`);
    expect(m.registration_endpoint).toBe(`${O}/api/oauth/register`);
    expect(m.code_challenge_methods_supported).toEqual(["S256"]);
    expect(m.token_endpoint_auth_methods_supported).toEqual(["none"]);
    expect(wwwAuthenticate(O)).toBe(`Bearer resource_metadata="${O}/.well-known/oauth-protected-resource"`);
  });
});

describe("validRedirect", () => {
  it("takes https, loopback http and app schemes; refuses the rest", () => {
    for (const ok of ["https://claude.ai/api/mcp/auth_callback", "http://localhost:3334/cb", "http://127.0.0.1:8080/cb", "cursor://anysphere.cursor-mcp/oauth/callback"]) {
      expect(validRedirect(ok), ok).toBe(true);
    }
    for (const bad of ["http://evil.example/cb", "javascript:alert(1)", "data:text/html,x", "https://a.example/cb#frag", "not a url", "file:///etc/passwd", "https://user:pw@a.example/cb"]) {
      expect(validRedirect(bad), bad).toBe(false);
    }
  });
});

describe("parseRegistration", () => {
  it("keeps a name and valid redirect URIs", () => {
    const r = parseRegistration({ client_name: "  Claude  ", redirect_uris: ["https://claude.ai/cb"], token_endpoint_auth_method: "none" });
    expect(r).toEqual({ ok: true, name: "Claude", redirectUris: ["https://claude.ai/cb"] });
  });
  it("names an unnamed client and cuts a long name", () => {
    const r = parseRegistration({ client_name: "x".repeat(200), redirect_uris: ["https://a.example/cb"] });
    expect(r.ok && r.name.length).toBe(60);
    const u = parseRegistration({ redirect_uris: ["https://a.example/cb"] });
    expect(u.ok && u.name).toBe("Assistant");
  });
  it("refuses bad redirect URIs, too many of them, and confidential clients", () => {
    expect(parseRegistration({ redirect_uris: ["http://evil.example"] })).toMatchObject({ ok: false, error: "invalid_redirect_uri" });
    expect(parseRegistration({ redirect_uris: [] })).toMatchObject({ ok: false, error: "invalid_redirect_uri" });
    expect(parseRegistration({ redirect_uris: Array(6).fill("https://a.example/cb") })).toMatchObject({ ok: false });
    expect(parseRegistration({ redirect_uris: ["https://a.example/cb"], token_endpoint_auth_method: "client_secret_basic" })).toMatchObject({ ok: false, error: "invalid_client_metadata" });
    expect(parseRegistration("nope")).toMatchObject({ ok: false });
  });
});

describe("parseAuthorize", () => {
  const base = { response_type: "code", client_id: CLIENT, redirect_uri: "https://claude.ai/cb", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "s1" };
  it("reads a PKCE code request", () => {
    expect(parseAuthorize(base)).toEqual({ ok: true, clientId: CLIENT, redirectUri: "https://claude.ai/cb", codeChallenge: CHALLENGE, state: "s1", scope: undefined });
  });
  it("needs S256 PKCE, a code response and a well-formed client id", () => {
    expect(parseAuthorize({ ...base, code_challenge_method: "plain" }).ok).toBe(false);
    expect(parseAuthorize({ ...base, code_challenge: "short" }).ok).toBe(false);
    expect(parseAuthorize({ ...base, response_type: "token" }).ok).toBe(false);
    expect(parseAuthorize({ ...base, client_id: "x' or 1=1" }).ok).toBe(false);
    expect(parseAuthorize({ ...base, state: "s".repeat(600) }).ok).toBe(false);
  });
});

describe("grantedScope", () => {
  it("never grants more than was asked for or than the user chose", () => {
    expect(grantedScope(undefined, "write")).toBe("write");
    expect(grantedScope("read write", "write")).toBe("write");
    expect(grantedScope("read write", "read")).toBe("read");
    expect(grantedScope("read", "write")).toBe("read");
    expect(grantedScope("read write", "admin")).toBe("read");
  });
});

describe("authorizeRedirect", () => {
  it("adds the code and state, keeping existing query", () => {
    expect(authorizeRedirect("https://a.example/cb?x=1", { code: "c", state: "s" })).toBe("https://a.example/cb?x=1&code=c&state=s");
    expect(authorizeRedirect("https://a.example/cb", { error: "access_denied" })).toBe("https://a.example/cb?error=access_denied");
  });
});

describe("parseTokenRequest", () => {
  const form = (o: Record<string, string>) => new URLSearchParams(o);
  const base = { grant_type: "authorization_code", code: "joc_" + "a".repeat(43), client_id: CLIENT, redirect_uri: "https://claude.ai/cb", code_verifier: VERIFIER };
  it("reads a code exchange", () => {
    expect(parseTokenRequest(form(base))).toEqual({ ok: true, code: base.code, clientId: CLIENT, redirectUri: base.redirect_uri, verifier: VERIFIER });
  });
  it("refuses other grants and malformed verifiers", () => {
    expect(parseTokenRequest(form({ ...base, grant_type: "refresh_token" }))).toMatchObject({ ok: false, error: "unsupported_grant_type" });
    expect(parseTokenRequest(form({ ...base, code_verifier: "short" }))).toMatchObject({ ok: false, error: "invalid_request" });
    expect(parseTokenRequest(form({ ...base, code: "" }))).toMatchObject({ ok: false, error: "invalid_request" });
  });
});
