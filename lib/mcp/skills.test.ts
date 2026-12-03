import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { handleMessage } from "./server";
import type { ToolContext } from "./tools";

const ctx: ToolContext = {
  db: new FakeDb(),
  userId: "unit-test-user",
  nowIso: "2026-11-29T00:00:00.000Z",
  scope: "read",
};
const version = "2026-07-28";
const meta = {
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};
const rpc = (method: string, params: Record<string, unknown> = {}) => ({ jsonrpc: "2.0", id: "one", method, params });
const modern = (method: string, params: Record<string, unknown> = {}) =>
  handleMessage(rpc(method, { ...params, _meta: meta }), ctx);
const names = ["record-application-event", "prepare-interview-round", "weekly-pipeline-review", "prepare-application", "capture-cv-point"];
const uriFor = (name: string) => `skill://${name}/SKILL.md`;

describe("Skills over MCP (SEP-2640)", () => {
  it("advertises Skills and Resources in stateless server/discover", async () => {
    expect(await modern("server/discover")).toMatchObject({
      jsonrpc: "2.0",
      id: "one",
      result: {
        supportedVersions: [version, "2025-06-18", "2025-03-26", "2024-11-05"],
        capabilities: { tools: {}, resources: {}, extensions: { "io.modelcontextprotocol/skills": {} } },
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "jobsearch" } },
        resultType: "complete",
        ttlMs: expect.any(Number),
        cacheScope: "private",
      },
    });
  });

  it("lists the static skills and their resources without including the body", async () => {
    const listing = await modern("skills/list");
    expect(listing?.result).toMatchObject({
      resultType: "complete",
      ttlMs: expect.any(Number),
      cacheScope: "private",
      skills: names.map((name) => ({
        uri: uriFor(name),
        frontmatter: { name, description: expect.any(String) },
        resources: [{ uri: uriFor(name), digest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/), size: expect.any(Number) }],
      })),
    });
    expect(listing?.result).not.toHaveProperty("nextCursor");
    expect(listing?.result).not.toHaveProperty("skills.0.text");
    expect((await modern("resources/list"))?.result).toMatchObject({
      resources: names.map((name) => ({ uri: uriFor(name), name, mimeType: "text/markdown" })),
    });
  });

  it.each(names)("fetches %s as a manifest and verifies the bytes of its Markdown resource", async (name) => {
    const uri = uriFor(name);
    const fetched = await modern("skills/get", { uri });
    const { skills } = (await modern("skills/list"))?.result as { skills: { uri: string }[] };
    const entry = skills.find((skill) => skill.uri === uri);
    expect(fetched?.result).toMatchObject({
      resultType: "complete",
      skill: entry,
      ttlMs: expect.any(Number),
      cacheScope: "private",
    });
    const read = await modern("resources/read", { uri });
    expect(read?.result).toMatchObject({
      resultType: "complete",
      contents: [{ uri, mimeType: "text/markdown", text: expect.stringMatching(new RegExp(`^---\\r?\\nname: ${name}\\r?\\n`)) }],
      ttlMs: expect.any(Number),
      cacheScope: "private",
    });
    const { contents: [{ text }] } = read?.result as { contents: { text: string }[] };
    expect(entry).toMatchObject({
      frontmatter: { description: JSON.parse(/^description: (.+)$/m.exec(text)![1]) },
      resources: [{
        uri,
        digest: `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`,
        size: Buffer.byteLength(text, "utf8"),
      }],
    });
  });

  it.each([
    ["skills/get", { uri: "skill://missing/SKILL.md" }],
    ["skills/get", { name: names[0] }],
    ["resources/read", { uri: "skill://record-application-event/../prepare-interview-round/SKILL.md" }],
  ])("returns invalid params for %s with %j", async (method, params) => {
    expect(await modern(method, params)).toMatchObject({ jsonrpc: "2.0", id: "one", error: { code: -32602 } });
  });

  it("does not add capabilities or alter tool payloads for legacy clients", async () => {
    for (const protocolVersion of ["2025-06-18", "2025-03-26", "2024-11-05", "unknown"]) {
      const init = await handleMessage(rpc("initialize", { protocolVersion }), ctx);
      expect(init?.result).toHaveProperty("protocolVersion", protocolVersion === "unknown" ? "2025-06-18" : protocolVersion);
      expect(init?.result).toHaveProperty("capabilities", { tools: {} });
      expect(init?.result).toHaveProperty("instructions", expect.stringContaining("Read with pipeline_summary"));
    }
    expect((await handleMessage(rpc("skills/list"), ctx))?.error?.code).toBe(-32601);

    const legacyList = (await handleMessage(rpc("tools/list"), ctx))?.result as { tools: { name: string }[] };
    expect(legacyList).not.toHaveProperty("resultType");
    expect(legacyList.tools.map(({ name }) => name)).not.toContain("set_stage");
    expect((await modern("tools/list"))?.result).toMatchObject({
      ...legacyList, resultType: "complete", cacheScope: "private", ttlMs: expect.any(Number),
    });

    const args = { name: "list_applications" };
    const legacyCall = (await handleMessage(rpc("tools/call", args), ctx))?.result as object;
    expect(legacyCall).toEqual({ content: [{ type: "text", text: '{"count":0,"applications":[]}' }], isError: false });
    expect((await modern("tools/call", args))?.result).toMatchObject({ ...legacyCall, resultType: "complete" });
  });
});
