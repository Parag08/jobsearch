import { many, one, type DbClient } from "./db";

/**
 * What a connected assistant changed (migration 0028): one row per MCP tool call that is not
 * read-only. Only the tool, the record it named and whether it worked - never the arguments.
 */
const TABLE = "agent_activity";
export const ACTIVITY_TARGET_MAX = 160;

export interface AgentActivity {
  tool: string;
  target: string | null;
  ok: boolean;
  at: string;
}

export async function logAgentActivity(db: DbClient, userId: string, entry: AgentActivity): Promise<void> {
  await one(
    db.from(TABLE).insert({ user_id: userId, tool: entry.tool.slice(0, 80), target: entry.target?.slice(0, ACTIVITY_TARGET_MAX) ?? null, ok: entry.ok, at: entry.at }).select().single(),
    TABLE,
    "log",
  );
}

export async function listAgentActivity(db: DbClient, userId: string, limit = 30): Promise<AgentActivity[]> {
  const rows = await many(
    db.from(TABLE).select("tool,target,ok,at").eq("user_id", userId).order("at", { ascending: false }).limit(limit),
    TABLE,
    "list",
  );
  return rows.map((r) => ({ tool: r.tool, target: r.target ?? null, ok: r.ok, at: r.at }));
}
