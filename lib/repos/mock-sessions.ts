import type { MockSession } from "../interview/mock";
import { HISTORY_LIMIT, many, one, oneOrNull, RepoError, type DbClient } from "./db";

/**
 * Running quick mock interviews (migration 0025). The session is kept here, never round-tripped
 * through the browser, so a page cannot post one running session again and again; each turn
 * advances the stored copy, and scoring removes it. Owners cannot write the table: create and
 * save go through create_mock_session / save_mock_session (migration 0033), which open only a
 * fresh interview and only append to a running one.
 */
const TABLE = "interview_mock_sessions";

export async function createMockSession(db: DbClient, userId: string, session: MockSession): Promise<string> {
  // Starting a different practice is not permission to delete a paused transcript.
  return one(db.rpc("create_mock_session", { p_user_id: userId, p_session: session }), TABLE, "create");
}

export interface MockSessionSummary { id: string; questionId: string; applicationId: string | null; status: string; updatedAt: string }
/** Bounded landing/history metadata: no candidate answers are shipped to the landing page. */
export async function listMockSessionSummaries(db: DbClient, userId: string): Promise<MockSessionSummary[]> {
  const rows = await many(db.from(TABLE).select("id,question_id,status,updated_at,session:session->applicationId")
    .eq("user_id", userId).eq("status", "running").order("updated_at", { ascending: false }).order("id").limit(HISTORY_LIMIT), TABLE, "list summaries");
  return rows.map((r) => ({ id: r.id, questionId: r.question_id, applicationId: typeof r.session === "string" ? r.session : null, status: r.status, updatedAt: r.updated_at ?? "" }));
}

export async function getMockSession(db: DbClient, userId: string, id: string): Promise<unknown | null> {
  const row = await oneOrNull(db.from(TABLE).select().eq("user_id", userId).eq("id", id).maybeSingle(), TABLE, "get");
  return row ? row.session : null;
}

export async function saveMockSession(db: DbClient, userId: string, id: string, session: MockSession): Promise<void> {
  await one(db.rpc("save_mock_session", { p_user_id: userId, p_id: id, p_session: session }), TABLE, "save");
}

export async function deleteMockSession(db: DbClient, userId: string, id: string): Promise<void> {
  const { error } = await db.from(TABLE).delete().eq("user_id", userId).eq("id", id);
  if (error) throw new RepoError(TABLE, "delete", error.message);
}
