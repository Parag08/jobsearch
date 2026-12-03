"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_COOKIE, DEMO_KITS_COOKIE } from "@/lib/demo/visitors";
import { getWorkspace } from "@/lib/db";
import { createOAuthCode, getOAuthClient } from "@/lib/db/oauth";
import { hashToken } from "@/lib/agent/token";
import { authorizeRedirect, grantedScope, parseAuthorize } from "@/lib/oauth/protocol";

export interface ConsentState {
  error?: string;
}

/**
 * Allow or cancel. The request is read again from the form and checked again against the
 * registered client: nothing redirects to an address the client did not register.
 */
export async function decideAction(_prev: ConsentState, f: FormData): Promise<ConsentState> {
  const w = await getWorkspace();
  if (!w || w.mode !== "live") return { error: "Sign in to JobSearch first, then try again from your assistant." };
  const get = (k: string) => {
    const v = f.get(k);
    return typeof v === "string" && v !== "" ? v : undefined;
  };
  const req = parseAuthorize({
    response_type: "code", code_challenge_method: "S256",
    client_id: get("client_id"), redirect_uri: get("redirect_uri"), code_challenge: get("code_challenge"),
    state: get("state"), scope: get("scope"),
  });
  if (!req.ok) return { error: req.reason };
  const client = await getOAuthClient(req.clientId);
  if (!client || !client.redirectUris.includes(req.redirectUri)) return { error: "This assistant is not registered with that return address." };

  if (f.get("decision") !== "allow") redirect(authorizeRedirect(req.redirectUri, { error: "access_denied", state: req.state }));

  const code = "joc_" + randomBytes(32).toString("base64url");
  const stored = await createOAuthCode({
    userId: w.userId, clientId: client.id, redirectUri: req.redirectUri,
    codeHash: hashToken(code), codeChallenge: req.codeChallenge, scope: grantedScope(req.scope, f.get("access")),
  });
  if (!stored) return { error: "Could not connect. Open JobSearch once, then try again from your assistant." };
  redirect(authorizeRedirect(req.redirectUri, { code, state: req.state }));
}

/** Leave the demo and come back to the same request, which then asks for sign-in if needed. */
export async function leaveDemoAction(f: FormData): Promise<void> {
  const req = parseAuthorize(Object.fromEntries([...f.entries()].filter((e): e is [string, string] => typeof e[1] === "string")));
  const jar = await cookies();
  jar.delete(DEMO_COOKIE);
  jar.delete(DEMO_KITS_COOKIE);
  if (!req.ok) redirect("/signin");
  const query = new URLSearchParams();
  for (const [k, v] of f.entries()) if (typeof v === "string" && !k.startsWith("$")) query.set(k, v);
  redirect(`/oauth/authorize?${query}`);
}
