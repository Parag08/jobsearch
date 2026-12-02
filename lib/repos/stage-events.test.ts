import { describe, it, expect } from "vitest";
import { advance } from "../pipeline";
import { FakeDb } from "./fake-db";
import { insertApplication, updateApplication, type NewApplication } from "./applications";
import { backfillStageEvents, listStageEvents } from "./stage-events";

const base: NewApplication = {
  company: "Grab",
  role: "Senior PM",
  sectorId: null,
  stage: "saved",
  closedReason: null,
  jdExtract: null,
  cvVersionId: null,
  referralContactId: null,
  nextAction: null,
  savedAt: "2026-09-01",
  appliedAt: null,
  updatedAt: "2026-09-01",
};

describe("stage events repo", () => {
  it("records the insert and every stage change, in order, dated by the move", async () => {
    const db = new FakeDb();
    let app = await insertApplication(db, "u1", base);
    app = await updateApplication(db, "u1", advance(app, "applied", "2026-09-03"));
    app = await updateApplication(db, "u1", { ...app, nextAction: "chase", updatedAt: "2026-09-04" });
    app = await updateApplication(db, "u1", advance(app, "screening", "2026-09-10"));
    await updateApplication(db, "u1", advance(app, "closed", "2026-09-20", "lost"));

    expect(await listStageEvents(db, "u1")).toEqual([
      { applicationId: app.id, from: null, to: "saved", closedReason: null, at: "2026-09-01", backfilled: false },
      { applicationId: app.id, from: "saved", to: "applied", closedReason: null, at: "2026-09-03", backfilled: false },
      { applicationId: app.id, from: "applied", to: "screening", closedReason: null, at: "2026-09-10", backfilled: false },
      { applicationId: app.id, from: "screening", to: "closed", closedReason: "lost", at: "2026-09-20", backfilled: false },
    ]);
  });

  it("never returns another user's events", async () => {
    const db = new FakeDb();
    await insertApplication(db, "u2", base);
    expect(await listStageEvents(db, "u1")).toEqual([]);
  });
});

describe("backfillStageEvents", () => {
  it("says what migration 0027 can honestly say: applied on its date, then the stage it is in now, no from-stage", () => {
    const apps = [
      { ...base, id: "a", stage: "saved" as const },
      { ...base, id: "b", stage: "applied" as const, appliedAt: "2026-09-03" },
      { ...base, id: "c", stage: "closed" as const, closedReason: "lost" as const, appliedAt: "2026-09-03", updatedAt: "2026-10-01T08:00:00Z" },
    ];
    expect(backfillStageEvents(apps)).toEqual([
      { applicationId: "b", from: null, to: "applied", closedReason: null, at: "2026-09-03", backfilled: true },
      { applicationId: "c", from: null, to: "applied", closedReason: null, at: "2026-09-03", backfilled: true },
      { applicationId: "c", from: null, to: "closed", closedReason: "lost", at: "2026-10-01", backfilled: true },
    ]);
  });
});
