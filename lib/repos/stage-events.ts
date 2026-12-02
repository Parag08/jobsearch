import type { ClosedReason, Stage } from "../types";
import { manyByPage, type DbClient } from "./db";

/**
 * Stage history (migration 0027): one row per stage change of an application, written only by
 * the database trigger `applications_stage_event` (FakeDb mirrors it), so every path that moves
 * a stage is recorded. Read-only here. Feeds the Overview's Analytics tab (lib/analytics/flow.ts).
 */
const TABLE = "application_stage_events";

export interface StageEvent {
  applicationId: string;
  from: Stage | null;
  to: Stage;
  closedReason: ClosedReason | null;
  /** ISO date of the move. */
  at: string;
  /** Made by the migration from what the application said at the time, not seen happen. */
  backfilled: boolean;
}

export async function listStageEvents(db: DbClient, userId: string): Promise<StageEvent[]> {
  const rows = await manyByPage(
    db.from(TABLE).select("application_id,from_stage,to_stage,closed_reason,at,backfilled").eq("user_id", userId).order("at").order("id"),
    TABLE,
    "list",
  );
  return rows.map((r) => ({
    applicationId: r.application_id,
    from: r.from_stage ?? null,
    to: r.to_stage,
    closedReason: r.closed_reason ?? null,
    at: r.at.slice(0, 10),
    backfilled: r.backfilled ?? false,
  }));
}

/**
 * The history migration 0027 backfills for applications made before it, as events: applying (on
 * applied_at) and, past applied, the stage each is in now (on updated_at), each with no from-stage.
 * seedFakeDb uses it so the demo workspace has the history a live database would.
 */
export function backfillStageEvents(
  apps: { id: string; stage: Stage; closedReason: ClosedReason | null; appliedAt: string | null; updatedAt: string }[],
): StageEvent[] {
  return apps.flatMap((a) => [
    ...(a.appliedAt ? [{ applicationId: a.id, from: null, to: "applied" as Stage, closedReason: null, at: a.appliedAt.slice(0, 10), backfilled: true }] : []),
    ...(a.stage !== "saved" && a.stage !== "applied"
      ? [{ applicationId: a.id, from: null, to: a.stage, closedReason: a.closedReason, at: a.updatedAt.slice(0, 10), backfilled: true }]
      : []),
  ]);
}
