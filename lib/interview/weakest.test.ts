import { describe, expect, it } from "vitest";
import { WEAKEST, weakestArea } from "./weakest";
import type { Scores } from "./score";

const scores = (o: Partial<Scores> = {}): Scores => ({ structure: 4, ownership: 4, specificity: 4, impact: 4, reflection: 4, relevance: 4, ...o });
const at = (questionId: string, createdAt: string, o: Partial<Scores> = {}) => ({ questionId, createdAt, scores: scores(o) });

describe("weakestArea", () => {
  it("is null below the minimum number of scored answers", () => {
    expect(weakestArea([at("q1", "2026-01-01", { impact: 1 }), at("q2", "2026-01-02", { impact: 1 })])).toBeNull();
  });
  it("names the lowest average dimension and the questions that scored lowest on it", () => {
    const r = weakestArea([
      at("q1", "2026-01-01", { impact: 2 }), at("q2", "2026-01-02", { impact: 1 }),
      at("q3", "2026-01-03", { impact: 3 }), at("q4", "2026-01-04", { impact: 5, reflection: 3 }),
    ]);
    expect(r).toEqual({ dimension: "impact", average: 2.8, answers: 4, questionIds: ["q2", "q1", "q3"] });
  });
  it("uses only the latest attempt at each question", () => {
    const r = weakestArea([
      at("q1", "2026-01-01", { impact: 1 }), at("q1", "2026-02-01", { impact: 5 }),
      at("q2", "2026-01-02", { reflection: 2 }), at("q3", "2026-01-03", { reflection: 3 }),
    ]);
    expect(r?.dimension).toBe("reflection");
    expect(r?.answers).toBe(3);
    expect(r?.questionIds).toEqual(["q2", "q3", "q1"]);
  });
  it("is null when nothing is below the top score, and breaks ties in dimension order", () => {
    expect(weakestArea([at("a", "1"), at("b", "2"), at("c", "3")].map((x) => ({ ...x, scores: scores({ structure: 5, ownership: 5, specificity: 5, impact: 5, reflection: 5, relevance: 5 }) })))).toBeNull();
    expect(weakestArea([at("a", "1"), at("b", "2"), at("c", "3")])?.dimension).toBe("structure");
  });
  it("looks at the most recent questions only", () => {
    const old = at("old", "2020-01-01", { relevance: 1 });
    const recent = Array.from({ length: WEAKEST.recent }, (_, i) => at(`q${i}`, `2026-01-${String(i + 1).padStart(2, "0")}`, { ownership: 3 }));
    expect(weakestArea([old, ...recent])?.dimension).toBe("ownership");
  });
});
