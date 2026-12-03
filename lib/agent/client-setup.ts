/**
 * How to connect each kind of assistant to the MCP endpoint. Every snippet carries the
 * placeholder, never a real key: the key is shown once and the user pastes it themselves.
 */
export const KEY_PLACEHOLDER = "<YOUR_KEY>";

export interface ClientSetup {
  id: string;
  label: string;
  /** One line: where the snippet goes. */
  where: string;
  snippet: string;
  copyLabel: string;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function clientSetups(endpoint: string): ClientSetup[] {
  const auth = `Bearer ${KEY_PLACEHOLDER}`;
  return [
    {
      id: "claude-code",
      label: "Claude Code",
      where: "Run this in the terminal where Claude Code is installed.",
      snippet: `claude mcp add --transport http jobsearch ${endpoint} --header "Authorization: ${auth}"`,
      copyLabel: "Copy command",
    },
    {
      id: "cursor",
      label: "Cursor",
      where: "Add this to ~/.cursor/mcp.json.",
      snippet: json({ mcpServers: { jobsearch: { url: endpoint, headers: { Authorization: auth } } } }),
      copyLabel: "Copy config",
    },
    {
      id: "vscode",
      label: "VS Code (Copilot)",
      where: "Add this to .vscode/mcp.json, or your user mcp.json.",
      snippet: json({ servers: { jobsearch: { type: "http", url: endpoint, headers: { Authorization: auth } } } }),
      copyLabel: "Copy config",
    },
    {
      id: "codex",
      label: "Codex CLI",
      where: "Add this to ~/.codex/config.toml, and set JOBSEARCH_KEY to your key in your shell.",
      snippet: `[mcp_servers.jobsearch]\nurl = "${endpoint}"\nbearer_token_env_var = "JOBSEARCH_KEY"`,
      copyLabel: "Copy config",
    },
    {
      id: "bridge",
      label: "Claude Desktop or a local model",
      where: "For apps that only start local servers (Claude Desktop, LM Studio and others): add this to the app's MCP config. It needs Node.js.",
      snippet: json({
        mcpServers: { jobsearch: { command: "npx", args: ["-y", "mcp-remote", endpoint, "--header", `Authorization: ${auth}`] } },
      }),
      copyLabel: "Copy config",
    },
  ];
}
