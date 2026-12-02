import type { FakeDb } from "../repos/fake-db";
import type { ImportedWorkspace } from "../import/cvbuilder";
import {
  applicationCvRow,
  applicationRow,
  bulletRow,
  masterCvRow,
  profileRow,
  type ProfileRow,
  projectRow,
  sectorRow,
} from "../repos/rows";
import { backfillStageEvents } from "../repos/stage-events";

/**
 * Load an imported workspace into a FakeDb, preserving the import's ids so
 * every cross-reference resolves. This is the demo workspace: the app runs on
 * it whenever Supabase is not configured, and it is the in-memory twin of
 * what supabase/seed.sql writes to the live database.
 */
export function seedFakeDb(db: FakeDb, ws: ImportedWorkspace, profileExtras?: Pick<ProfileRow, "sourcing_evidence">): void {
  const userId = ws.profile.userId;
  db.seed("profiles", [{ ...profileRow(ws.profile), ...profileExtras }]);
  db.seed("sectors", ws.sectors.map((s) => ({ id: s.id, ...sectorRow(userId, s) })));
  db.seed("projects", ws.projects.map((p) => ({ id: p.id, ...projectRow(userId, p) })));
  db.seed(
    "bullets",
    ws.projects.flatMap((p) => p.bullets.map((b) => ({ id: b.id, ...bulletRow(userId, p.id, b) }))),
  );
  db.seed("master_cvs", ws.masterCvs.map((m) => ({ id: m.id, ...masterCvRow(userId, m) })));
  db.seed(
    "application_cvs",
    ws.applications.filter((a) => a.cv).map((a) => ({ id: a.cv!.id, ...applicationCvRow(userId, a.cv!) })),
  );
  db.seed(
    "applications",
    ws.applications.map((a) => ({ id: a.application.id, ...applicationRow(userId, a.application, a.jdRaw) })),
  );
  // What migration 0027's backfill writes on a live database, so the Analytics tab reads the same here.
  db.seed(
    "application_stage_events",
    backfillStageEvents(ws.applications.map((a) => a.application)).map((e) => ({
      user_id: userId, application_id: e.applicationId, from_stage: e.from, to_stage: e.to, closed_reason: e.closedReason, at: e.at, backfilled: true,
    })),
  );
}
