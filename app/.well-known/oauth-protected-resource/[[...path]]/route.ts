import { oauthJson, oauthPreflight, requestOrigin } from "@/lib/oauth/http";
import { resourceMetadata } from "@/lib/oauth/protocol";

export const dynamic = "force-dynamic";

/** RFC 9728. Also answers the path-suffixed form (`.../oauth-protected-resource/api/mcp`) clients try first. */
export function GET(request: Request): Response {
  return oauthJson(resourceMetadata(requestOrigin(request.headers)));
}

export const OPTIONS = oauthPreflight;
