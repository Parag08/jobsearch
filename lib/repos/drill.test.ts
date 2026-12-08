import { describe, expect, it } from "vitest";
import { FakeDb } from "./fake-db";
import { getStageReview, listDrillAttempts, listStageReviews, putStageReview, saveDrillAttempt, type NewDrillAttempt } from "./drill";
import { rulesReview } from "../drill/review";

const base: NewDrillAttempt = {
  day: "2026-12-08",
  stage: "probe",
  questionId: "custom:q1",
  question: "Why phases?",
  attempt: 1,
  transcript: "Two reasons.",
  seconds: 30,
  words: 2,
  fillers: 0,
  checks: [{ key: "count", pass: true, note: "Said two reasons." }],
  score: 4,
  fix: "Land it.",
  rewrite: null,
  progress: "",
  xp: 8,
  model: "m",
};

describe("drill repo", () => {
  it("saves answers and lists only the user's own, oldest first", async () => {
    const db = new FakeDb();
    await saveDrillAttempt(db, "u1", base, "2026-12-08T01:00:00Z");
    await saveDrillAttempt(db, "u1", { ...base, attempt: 2, score: 5 }, "2026-12-08T02:00:00Z");
    await saveDrillAttempt(db, "u2", base, "2026-12-08T03:00:00Z");
    const mine = await listDrillAttempts(db, "u1");
    expect(mine.map((a) => a.attempt)).toEqual([1, 2]);
    expect(mine[0]).toMatchObject({ stage: "probe", day: "2026-12-08", checks: [{ key: "count", pass: true }] });
  });

  it("keeps one review per day and stage", async () => {
    const db = new FakeDb();
    const r = rulesReview("probe", []);
    await putStageReview(db, "u1", "2026-12-08", r, "2026-12-08T01:00:00Z");
    await putStageReview(db, "u1", "2026-12-08", { ...r, focus: "new" }, "2026-12-08T02:00:00Z");
    expect((await getStageReview(db, "u1", "2026-12-08", "probe"))?.focus).toBe("new");
    expect(await listStageReviews(db, "u1", "2026-12-08")).toHaveLength(1);
    expect(await getStageReview(db, "u2", "2026-12-08", "probe")).toBeNull();
  });
});
