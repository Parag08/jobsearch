import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/mcp/route";
import { FakeDb } from "../repos/fake-db";
import { getAgentWorkspace } from "../db/agent";

vi.mock("../db/agent", () => ({ getAgentWorkspace: vi.fn() }));
vi.mock("../services/settings", () => ({ envFor: vi.fn().mockResolvedValue({}) }));

const version = "2026-07-28";
const meta = {
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientCapabilities": {},
};
const discover = { jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: meta } };
const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/mcp", { method: "POST", body: JSON.stringify(body), headers });
const discoverHeaders = { "Mcp-Protocol-Version": version, "Mcp-Method": "server/discover" };

beforeEach(() => {
  vi.mocked(getAgentWorkspace).mockResolvedValue({
    ok: true,
    workspace: { db: new FakeDb(), userId: "user", scope: "read" },
  });
});

describe("Skills over Streamable HTTP", () => {
  it("requires agent authorization before discovery or resource reads", async () => {
    vi.mocked(getAgentWorkspace).mockResolvedValue({ ok: false, reason: "unauthorized" });
    for (const body of [discover, { ...discover, method: "resources/read" }]) {
      expect((await POST(request(body))).status).toBe(401);
    }
  });

  it("accepts a valid modern POST and does not create a session", async () => {
    const res = await POST(request(discover, discoverHeaders));
    expect(res.status).toBe(200);
    expect(res.headers.get("Mcp-Session-Id")).toBeNull();
    expect(await res.json()).toMatchObject({ id: 1, result: { capabilities: { extensions: { "io.modelcontextprotocol/skills": {} } } } });
  });

  it("rejects browser-origin modern requests", async () => {
    expect((await POST(request(discover, { ...discoverHeaders, Origin: "https://example.com" }))).status).toBe(403);
  });

  it.each([
    {},
    { ...discoverHeaders, "Mcp-Protocol-Version": "2025-06-18" },
    { ...discoverHeaders, "Mcp-Method": "tools/list" },
  ])("rejects a missing or mismatched modern header (%j)", async (headers) => {
    const res = await POST(request(discover, headers));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ id: 1, error: { code: -32020 } });
  });

  it("compares Mcp-Name with resources/read, including the base64 form", async () => {
    const uri = "skill://record-application-event/SKILL.md";
    const body = { ...discover, method: "resources/read", params: { _meta: meta, uri } };
    const headers = { ...discoverHeaders, "Mcp-Method": "resources/read" };
    const valid = await POST(request(body, { ...headers, "Mcp-Name": `=?base64?${Buffer.from(uri).toString("base64")}?=` }));
    expect(valid.status).toBe(200);
    const invalid = await POST(request(body, { ...headers, "Mcp-Name": "skill://wrong/SKILL.md" }));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ id: 1, error: { code: -32020 } });
  });

  it("returns a modern unsupported-version error with the supported versions", async () => {
    const requested = "2027-01-01";
    const body = { ...discover, params: { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": requested } } };
    const headers = { ...discoverHeaders, "Mcp-Protocol-Version": requested };
    const res = await POST(request(body, headers));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ id: 1, error: { code: -32022, data: { requested, supported: expect.arrayContaining([version]) } } });
  });

  it("does not change the HTTP response for legacy requests", async () => {
    const legacy = await POST(request({ jsonrpc: "2.0", id: 1, method: "skills/list" }));
    expect(legacy.status).toBe(200);
    expect(await legacy.json()).toMatchObject({ id: 1, error: { code: -32601 } });
    const modern = await POST(request({ ...discover, method: "resources/directory/read" }, { ...discoverHeaders, "Mcp-Method": "resources/directory/read" }));
    expect(modern.status).toBe(404);
    expect(await modern.json()).toMatchObject({ id: 1, error: { code: -32601 } });
  });
});
