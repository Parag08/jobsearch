import type { Outcome } from "../outcomes/outcome";
import { oneOrNull, RepoError, type DbClient } from "./db";

/** Outcome records (application_outcomes, migration 0030): one per closed application, typed by the user. */
const TABLE = "application_outcomes";

export async function getOutcome(db: DbClient, userId: string, applicationId: string): Promise<Outcome | null> {
  const row = await oneOrNull(db.from(TABLE).select().eq("user_id", userId).eq("application_id", applicationId).maybeSingle(), TABLE, "get");
  return row ? { reachedStage: row.reached_stage ?? null, closedBy: row.closed_by, notes: row.notes } : null;
}

export async function putOutcome(db: DbClient, userId: string, applicationId: string, o: Outcome, nowIso: string): Promise<void> {
  const { error } = await db.from(TABLE).upsert(
    { user_id: userId, application_id: applicationId, reached_stage: o.reachedStage, closed_by: o.closedBy, notes: o.notes, updated_at: nowIso },
    { onConflict: "application_id" },
  );
  if (error) throw new RepoError(TABLE, "put", error.message);
}
