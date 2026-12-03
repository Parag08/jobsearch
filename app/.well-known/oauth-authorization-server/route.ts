import { oauthJson, oauthPreflight, requestOrigin } from "@/lib/oauth/http";
import { serverMetadata } from "@/lib/oauth/protocol";

export const dynamic = "force-dynamic";

/** RFC 8414. */
export function GET(request: Request): Response {
  return oauthJson(serverMetadata(requestOrigin(request.headers)));
}

export const OPTIONS = oauthPreflight;
