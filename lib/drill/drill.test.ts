import { describe, expect, it } from "vitest";
import { buildCheckPrompt, parseCheck, rewriteIsGrounded } from "./check";
import { buildLesson, nextQuestion, stagePool, type DrillQuestion } from "./plan";
import { dayXp, levelFor, stageProgress, streak, week, weakestCheck, xpFor, type DrillAttempt } from "./progress";
import { buildReviewPrompt, parseReview, reviewNumbers, rulesReview } from "./review";
import { stageOfTag, STAGES } from "./stages";

const q = (id: string, stage: DrillQuestion["stage"], source: DrillQuestion["source"] = "mine"): DrillQuestion => ({ id, stage, text: `Q ${id}`, modelAnswer: null, source });

let n = 0;
const att = (p: Partial<DrillAttempt> & Pick<DrillAttempt, "questionId" | "day">): DrillAttempt => ({
  id: `a${++n}`,
  stage: "headline",
  question: "Q",
  attempt: 1,
  transcript: "said",
  seconds: 10,
  words: 10,
  fillers: 0,
  checks: [],
  score: 3,
  fix: "fix",
  rewrite: null,
  xp: 6,
  createdAt: `${p.day}T0${n % 10}:00:00Z`,
  ...p,
});

describe("stages", () => {
  it("reads a stage from a drill tag and ignores other tags", () => {
    expect(stageOfTag("drill:probe")).toBe("probe");
    expect(stageOfTag("drill:nope")).toBeNull();
    expect(stageOfTag("structure")).toBeNull();
    expect(stageOfTag(null)).toBeNull();
  });
});

describe("lesson", () => {
  const starters = [q("s1", "headline", "starter"), q("s2", "probe", "starter")];

  it("uses the user's own questions for a stage when there are any, else the starters", () => {
    const mine = [q("m1", "headline")];
    expect(stagePool("headline", mine, starters).map((x) => x.id)).toEqual(["m1"]);
    expect(stagePool("probe", mine, starters).map((x) => x.id)).toEqual(["s2"]);
  });

  it("asks never-asked questions first, then the lowest latest score", () => {
    const mine = ["h1", "h2", "h3", "h4", "h5", "h6"].map((id) => q(id, "headline"));
    const past = [
      att({ questionId: "h1", day: "2026-12-01", score: 5 }),
      att({ questionId: "h2", day: "2026-12-01", score: 2 }),
      att({ questionId: "h3", day: "2026-12-01", score: 4 }),
      att({ questionId: "h4", day: "2026-12-01", score: 3 }),
    ];
    const lesson = buildLesson(mine, [], past, "2026-12-08");
    expect(lesson.stages[0].questions.map((x) => x.id)).toEqual(["h5", "h6", "h2", "h4"]);
    expect(lesson.current).toBe("headline");
  });

  it("keeps today's answered questions in the lesson, so a reload does not reshuffle", () => {
    const mine = ["h1", "h2", "h3", "h4", "h5"].map((id) => q(id, "headline"));
    const today = [att({ questionId: "h5", day: "2026-12-08" })];
    const lesson = buildLesson(mine, [], today, "2026-12-08");
    const stage = lesson.stages[0];
    expect(stage.questions[0].id).toBe("h5");
    expect(stage.answered).toEqual(["h5"]);
    expect(nextQuestion(stage)?.id).toBe("h1");
  });

  it("completes a stage when every lesson question has an answer, and moves on", () => {
    const mine = [q("h1", "headline"), q("p1", "probe")];
    const lesson = buildLesson(mine, [], [att({ questionId: "h1", day: "2026-12-08" })], "2026-12-08");
    expect(lesson.stages[0].complete).toBe(true);
    expect(lesson.current).toBe("probe");
  });

  it("has no current stage when everything is answered", () => {
    const lesson = buildLesson([q("h1", "headline")], [], [att({ questionId: "h1", day: "2026-12-08" })], "2026-12-08");
    expect(lesson.current).toBeNull();
  });
});

describe("progress", () => {
  it("gives 2 XP per point and a bonus only when a redo improves", () => {
    expect(xpFor(3, null)).toBe(6);
    expect(xpFor(4, 2)).toBe(13);
    expect(xpFor(2, 3)).toBe(4);
  });

  it("levels up on thresholds and stops at the top", () => {
    expect(levelFor(0)).toEqual({ level: 0, xp: 0, into: 0, span: 40 });
    expect(levelFor(130)).toMatchObject({ level: 2, into: 10, span: 130 });
    expect(levelFor(9999)).toMatchObject({ level: 5, span: null });
  });

  it("counts a streak through yesterday until today's lesson starts", () => {
    const days = ["2026-12-05", "2026-12-06", "2026-12-07"].map((day) => ({ day }));
    expect(streak(days, "2026-12-08")).toEqual({ days: 3, doneToday: false });
    expect(streak([...days, { day: "2026-12-08" }], "2026-12-08")).toEqual({ days: 4, doneToday: true });
    expect(streak(days, "2026-12-10").days).toBe(0);
  });

  it("lays out the week oldest first", () => {
    const w = week([{ day: "2026-12-08", xp: 10 }, { day: "2026-12-08", xp: 5 }, { day: "2026-12-02", xp: 3 }], "2026-12-08");
    expect(w).toHaveLength(7);
    expect(w[0]).toEqual({ day: "2026-12-02", xp: 3 });
    expect(w[6]).toEqual({ day: "2026-12-08", xp: 15 });
  });

  it("adds the stage bonus to the day's XP", () => {
    expect(dayXp([att({ questionId: "h1", day: "d", xp: 8 })], ["headline"])).toBe(18);
  });

  it("counts mastered questions by their latest score and compares recent averages", () => {
    const attempts = [
      att({ questionId: "h1", day: "2026-12-01", score: 2, createdAt: "2026-12-01T01:00:00Z" }),
      att({ questionId: "h1", day: "2026-12-02", score: 4, createdAt: "2026-12-02T01:00:00Z" }),
      att({ questionId: "h2", day: "2026-12-02", score: 5, createdAt: "2026-12-02T02:00:00Z" }),
    ];
    const p = stageProgress(attempts, { headline: ["h1", "h2", "h3"], probe: [], story: [], scenario: [] });
    expect(p[0]).toMatchObject({ stage: "headline", mastered: 2, total: 3, recent: 3.7, before: null });
  });

  it("finds the check missed most often", () => {
    const checks = (pass: [boolean, boolean]) => [{ key: "headline" as const, pass: pass[0], note: "" }, { key: "land" as const, pass: pass[1], note: "" }];
    expect(weakestCheck([{ checks: checks([true, false]) }, { checks: checks([false, false]) }])).toEqual({ key: "land", missed: 2, of: 2 });
    expect(weakestCheck([{ checks: checks([true, true]) }])).toBeNull();
  });
});

describe("check", () => {
  it("asks only for the stage's checks and includes the redo context", () => {
    const p = buildCheckPrompt({
      stage: "probe",
      question: "Why phases?",
      transcript: "Because...",
      seconds: 50,
      fillers: 2,
      modelAnswer: null,
      previous: { transcript: "old", fix: "Say the count", score: 2 },
    });
    expect(p).toContain('"count"');
    expect(p).not.toContain('"result"');
    expect(p).toContain("long");
    expect(p).toContain("Say the count");
  });

  it("parses into exactly the stage's checks and clamps the score", () => {
    const r = parseCheck({ checks: [{ key: "headline", pass: true, note: "ok" }, { key: "bogus", pass: true }], score: 9, fix: "Say it", rewrite: "Two reasons." }, "probe", "two reasons");
    expect(r.checks.map((c) => c.key)).toEqual(STAGES.probe.checks);
    expect(r.checks[0].pass).toBe(true);
    expect(r.checks[1].pass).toBe(false);
    expect(r.score).toBe(5);
  });

  it("refuses a reply with no score or fix", () => {
    expect(() => parseCheck({ fix: "x" }, "headline", "")).toThrow();
    expect(() => parseCheck({ score: 3 }, "headline", "")).toThrow();
  });

  it("drops a rewrite that states a number the candidate never said", () => {
    expect(rewriteIsGrounded("We migrated 10 PB, $1M revenue.", "we migrated 10 petabytes and 1 million")).toBe(true);
    expect(rewriteIsGrounded("We migrated 50 PB.", "we migrated 10 petabytes")).toBe(false);
    expect(parseCheck({ score: 3, fix: "f", rewrite: "It took 6 weeks." }, "headline", "it took a while").rewrite).toBeNull();
  });
});

describe("review", () => {
  const checks = [{ key: "headline" as const, pass: false, note: "" }, { key: "land" as const, pass: true, note: "" }];
  const tries = [
    att({ questionId: "p1", day: "d", stage: "probe", score: 2, checks, createdAt: "d1" }),
    att({ questionId: "p1", day: "d", stage: "probe", attempt: 2, score: 4, checks, createdAt: "d2" }),
    att({ questionId: "p2", day: "d", stage: "probe", score: 3, checks, createdAt: "d3" }),
  ];

  it("averages each question's best try and counts improved redos", () => {
    expect(reviewNumbers(tries)).toMatchObject({ average: 3.5, redos: 1, redosImproved: 1, weakest: { key: "headline", missed: 3 } });
  });

  it("names the next stage in the prompt", () => {
    expect(buildReviewPrompt("probe", tries, "story")).toContain("Story");
  });

  it("needs a focus from the model, and falls back to rules", () => {
    expect(() => parseReview({ wentWell: "x" }, "probe", reviewNumbers(tries))).toThrow();
    const r = rulesReview("probe", tries);
    expect(r.focus.toLowerCase()).toContain("first sentence");
    expect(r.wentWell).toContain("3 of 3");
  });
});

describe("pool", async () => {
  const { STARTERS, myDrillQuestions } = await import("./pool");
  it("has starters for every stage", () => {
    for (const s of ["headline", "probe", "story", "scenario"]) expect(STARTERS.some((q) => q.stage === s)).toBe(true);
  });
  it("takes only drill-tagged questions and attaches their model answer", () => {
    const mine = myDrillQuestions(
      [{ id: "1", text: "Why?", tag: "drill:probe" }, { id: "2", text: "Other", tag: "structure" }],
      [{ questionId: "custom:1", text: "Because." }],
    );
    expect(mine).toEqual([{ id: "custom:1", stage: "probe", text: "Why?", modelAnswer: "Because.", source: "mine" }]);
  });
});

describe("quantities guard", async () => {
  const { inventedQuantities, quantities } = await import("./quantities");
  it("treats equivalent formats as the same quantity", () => {
    expect([...quantities("10,000 users")]).toEqual(["10000"]);
    expect(inventedQuantities("about 10k users", "ten thousand users")).toEqual([]);
    expect(inventedQuantities("$1M in recurring revenue", "one million dollars of recurring revenue")).toEqual([]);
    expect(inventedQuantities("30% lower costs", "costs down 30 percent")).toEqual([]);
  });
  it("rejects a changed scale", () => {
    expect(inventedQuantities("10 million users", "10 thousand users")).toEqual(["10000000"]);
  });
  it("rejects a new spelled-out quantity", () => {
    expect(inventedQuantities("It took six weeks.", "it took a while")).toEqual(["6"]);
    expect(rewriteIsGrounded("We shipped in 2023.", "we shipped last year")).toBe(false);
  });
  it("allows the counts a restructure adds, and a bare one", () => {
    expect(inventedQuantities("Two reasons. First, testing. The one thing I'd change is scope.", "testing and scope")).toEqual([]);
    expect(inventedQuantities("Three steps: plan, build, ship.", "plan build ship")).toEqual([]);
  });
});

describe("lesson after the pool changes", () => {
  const starters = ["h1", "h2", "h3", "h4", "h5"].map((id) => q(`drill-starter:${id}`, "headline", "starter"));
  const answer = (id: string) => att({ questionId: `drill-starter:${id}`, day: "2026-12-08", stage: "headline", createdAt: `2026-12-08T01:0${id.slice(1)}:00Z` });

  it("keeps a finished starter stage complete when the user adds their first own question", () => {
    const today = ["h1", "h2", "h3", "h4"].map(answer);
    const lesson = buildLesson([q("custom:1", "headline")], starters, today, "2026-12-08");
    expect(lesson.stages[0].complete).toBe(true);
    expect(lesson.stages[0].questions).toHaveLength(4);
  });

  it("keeps a partly done stage's answers and fills the rest from the new pool", () => {
    const lesson = buildLesson([q("custom:1", "headline")], starters, ["h1", "h2"].map(answer), "2026-12-08");
    expect(lesson.stages[0].questions.map((x) => x.id)).toEqual(["drill-starter:h1", "drill-starter:h2", "custom:1"]);
    expect(lesson.stages[0].complete).toBe(false);
  });

  it("rebuilds a question from its answer when it is in no pool any more", () => {
    const gone = att({ questionId: "custom:deleted", question: "Old question", day: "2026-12-08", stage: "headline" });
    const lesson = buildLesson([], [], [gone], "2026-12-08");
    expect(lesson.stages[0].questions[0]).toMatchObject({ id: "custom:deleted", text: "Old question", source: "mine" });
    expect(lesson.stages[0].complete).toBe(true);
  });
});
