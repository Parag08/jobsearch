import { registerOAuthClient } from "@/lib/db/oauth";
import { oauthJson, oauthPreflight } from "@/lib/oauth/http";
import { parseRegistration } from "@/lib/oauth/protocol";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;

/** RFC 7591 dynamic registration, public clients only. Capped per hour in the database. */
export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return oauthJson({ error: "invalid_client_metadata", error_description: "Request too large." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return oauthJson({ error: "invalid_client_metadata", error_description: "Send JSON." }, 400);
  }
  const r = parseRegistration(body);
  if (!r.ok) return oauthJson({ error: r.error, error_description: r.description }, 400);
  const id = await registerOAuthClient(r.name, r.redirectUris);
  if (!id) return oauthJson({ error: "temporarily_unavailable", error_description: "Registration is not available right now. Try again later." }, 503, { "Retry-After": "600" });
  return oauthJson({
    client_id: id,
    client_name: r.name,
    redirect_uris: r.redirectUris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code"],
    response_types: ["code"],
  }, 201);
}

export const OPTIONS = oauthPreflight;
