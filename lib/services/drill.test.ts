import { describe, expect, it } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { upsertCustomQuestion } from "../repos/custom-questions";
import { acceptDay, checkDrillAnswer, loadDrill, reviewDrillStage } from "./drill";

const caller = () => ({ db: new FakeDb(), userId: "u1", cannedAi: true });
const DAY = "2026-12-08";

describe("drill service", () => {
  it("accepts the browser's day only within a day of the server's", () => {
    const now = new Date("2026-12-08T03:00:00Z");
    expect(acceptDay("2026-12-08", now)).toBe("2026-12-08");
    expect(acceptDay("2026-12-07", now)).toBe("2026-12-07");
    expect(acceptDay("2026-12-01", now)).toBeNull();
    expect(acceptDay("nope", now)).toBeNull();
  });

  it("starts a new user on starter questions, four stages", async () => {
    const s = await loadDrill(caller(), DAY);
    expect(s.lesson.stages.map((x) => x.questions.length)).toEqual([4, 3, 2, 1]);
    expect(s.usingStarters).toBe(true);
    expect(s.lesson.current).toBe("headline");
  });

  it("uses the user's own drill-tagged questions for a stage", async () => {
    const w = caller();
    await upsertCustomQuestion(w.db, "u1", { externalRef: "x", text: "Why phases?", tag: "drill:probe" });
    const s = await loadDrill(w, DAY);
    expect(s.lesson.stages[1].questions.map((q) => q.text)).toEqual(["Why phases?"]);
  });

  it("checks an answer, numbers the redo and gives the redo bonus when it improves", async () => {
    const w = caller();
    const s = await loadDrill(w, DAY);
    const q = s.lesson.stages[1].questions[0];
    const first = await checkDrillAnswer(w, { day: DAY, questionId: q.id, transcript: "Because it was easier to test each part", seconds: 25 }, {});
    if ("error" in first) throw new Error(first.error);
    expect(first.attempt).toMatchObject({ attempt: 1, score: 3, xp: 6, stage: "probe" });
    expect(first.attempt.checks.map((c) => c.key)).toEqual(["headline", "count", "overlap", "land"]);
    const redo = await checkDrillAnswer(w, { day: DAY, questionId: q.id, transcript: "Two reasons. First testing. So it shipped.", seconds: 20 }, {});
    if ("error" in redo) throw new Error(redo.error);
    expect(redo.attempt).toMatchObject({ attempt: 2, score: 4, xp: 13 });
    const after = await loadDrill(w, DAY);
    expect(after.streak).toEqual({ days: 1, doneToday: true });
    expect(after.lesson.stages[1].answered).toEqual([q.id]);
  });

  it("refuses an empty answer or an unknown question", async () => {
    const w = caller();
    expect(await checkDrillAnswer(w, { day: DAY, questionId: "drill-starter:h1", transcript: "um", seconds: 1 }, {})).toHaveProperty("error");
    expect(await checkDrillAnswer(w, { day: DAY, questionId: "custom:nope", transcript: "a real answer here", seconds: 5 }, {})).toHaveProperty("error");
  });

  it("reviews a finished stage once and saves it", async () => {
    const w = caller();
    expect(await reviewDrillStage(w, DAY, "headline", {})).toHaveProperty("error");
    await checkDrillAnswer(w, { day: DAY, questionId: "drill-starter:h1", transcript: "I build migration products for enterprise customers.", seconds: 6 }, {});
    const r = await reviewDrillStage(w, DAY, "headline", {});
    if ("error" in r) throw new Error(r.error);
    expect(r.focus).toContain("So");
    expect(r.average).toBe(3);
    expect((await loadDrill(w, DAY)).reviews).toHaveLength(1);
  });
});

describe("drill service after the pool changes", () => {
  it("lets the user retry a question answered today after it left the pool", async () => {
    const w = caller();
    await checkDrillAnswer(w, { day: DAY, questionId: "drill-starter:h1", transcript: "I build migration products for customers.", seconds: 6 }, {});
    await upsertCustomQuestion(w.db, "u1", { externalRef: "x", text: "Mine", tag: "drill:headline" });
    const s = await loadDrill(w, DAY);
    expect(s.lesson.stages[0].questions.map((q) => q.id)).toContain("drill-starter:h1");
    const redo = await checkDrillAnswer(w, { day: DAY, questionId: "drill-starter:h1", transcript: "I build migration products, so customers move safely.", seconds: 7 }, {});
    expect(redo).toHaveProperty("attempt.attempt", 2);
  });
});
