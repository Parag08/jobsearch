import { asObject, requestMeta, STATELESS_VERSION, VERSION_KEY, type RpcResponse } from "./server";

export function usesStatelessHttp(body: unknown, headers: Headers): boolean {
  return headers.get("Mcp-Protocol-Version") === STATELESS_VERSION ||
    requestMeta(body)?.[VERSION_KEY] !== undefined;
}

function decodeName(header: string | null): string | undefined {
  if (!header) return undefined;
  if (!header.startsWith("=?base64?") || !header.endsWith("?=")) return header;
  try {
    return Buffer.from(atob(header.slice(9, -2)), "latin1").toString("utf8");
  } catch {
    return undefined;
  }
}

export function validateStatelessHeaders(body: unknown, headers: Headers): RpcResponse | undefined {
  const rpc = asObject(body);
  const id = typeof rpc?.id === "string" || typeof rpc?.id === "number" ? rpc.id : null;
  if (!rpc) return { jsonrpc: "2.0", id, error: { code: -32600, message: "Expected one JSON-RPC message." } };
  const { method } = rpc;
  if (typeof method !== "string" || rpc.jsonrpc !== "2.0" || (id === null && rpc.id !== undefined)) {
    return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } };
  }
  if (rpc.id === undefined) return undefined;
  const mismatch = (name: string): RpcResponse => ({
    jsonrpc: "2.0", id, error: { code: -32020, message: `Missing or mismatched ${name} header.` },
  });

  const version = headers.get("Mcp-Protocol-Version");
  if (!version || version !== requestMeta(rpc)?.[VERSION_KEY]) return mismatch("Mcp-Protocol-Version");
  if (headers.get("Mcp-Method") !== method) return mismatch("Mcp-Method");
  if (method === "tools/call" || method === "resources/read" || method === "prompts/get") {
    const params = asObject(rpc.params);
    const name = params?.[method === "tools/call" ? "name" : "uri"];
    if (typeof name !== "string" || decodeName(headers.get("Mcp-Name")) !== name) return mismatch("Mcp-Name");
  }
}

export function statelessStatus(reply: RpcResponse): number {
  switch (reply.error?.code) {
    case -32601: return 404;
    case -32600:
    case -32602:
    case -32020:
    case -32022: return 400;
    default: return 200;
  }
}
