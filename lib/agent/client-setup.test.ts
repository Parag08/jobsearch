import { describe, it, expect } from "vitest";
import { clientSetups, KEY_PLACEHOLDER } from "./client-setup";

const ENDPOINT = "https://jobs.example/api/mcp";

describe("clientSetups", () => {
  const setups = clientSetups(ENDPOINT);

  it("covers the common assistants, each with the endpoint and no real key", () => {
    expect(setups.map((s) => s.id)).toEqual(["claude-code", "cursor", "vscode", "codex", "bridge"]);
    for (const s of setups) {
      expect(s.snippet).toContain(ENDPOINT);
      expect(s.where.length).toBeGreaterThan(0);
    }
    for (const s of setups.filter((x) => x.id !== "codex")) expect(s.snippet).toContain(`Bearer ${KEY_PLACEHOLDER}`);
  });

  it("writes valid JSON for the config-file clients", () => {
    const cursor = JSON.parse(setups.find((s) => s.id === "cursor")!.snippet);
    expect(cursor.mcpServers.jobsearch).toEqual({ url: ENDPOINT, headers: { Authorization: `Bearer ${KEY_PLACEHOLDER}` } });
    const vscode = JSON.parse(setups.find((s) => s.id === "vscode")!.snippet);
    expect(vscode.servers.jobsearch.type).toBe("http");
    const bridge = JSON.parse(setups.find((s) => s.id === "bridge")!.snippet);
    expect(bridge.mcpServers.jobsearch.args).toEqual(["-y", "mcp-remote", ENDPOINT, "--header", "Authorization:${AUTH_HEADER}"]);
    expect(bridge.mcpServers.jobsearch.env).toEqual({ AUTH_HEADER: `Bearer ${KEY_PLACEHOLDER}` });
    for (const arg of bridge.mcpServers.jobsearch.args) expect(arg).not.toContain(" ");
  });

  it("never points VS Code at a project file that could be committed with the key", () => {
    expect(setups.find((s) => s.id === "vscode")!.where).not.toContain(".vscode/");
  });
});
