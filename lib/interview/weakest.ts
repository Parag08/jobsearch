import { SCORE_DIMENSIONS, SCORE_MAX, type ScoreDimension, type Scores } from "./score";

/** Practice chosen by score (roadmap I3). Rules only: the scores are already stored with each attempt. */
export const WEAKEST = { minAnswers: 3, recent: 20, questions: 3 } as const;

export interface WeakestArea {
  dimension: ScoreDimension;
  /** Mean of that dimension over the answers counted, one decimal. */
  average: number;
  /** Questions counted: the latest attempt at each of the most recent ones. */
  answers: number;
  /** Questions to practise again, lowest on that dimension first. */
  questionIds: string[];
}

export function weakestArea(attempts: { questionId: string; createdAt: string; scores: Scores }[]): WeakestArea | null {
  const latest = new Map<string, (typeof attempts)[number]>();
  for (const a of attempts) {
    const seen = latest.get(a.questionId);
    if (!seen || a.createdAt > seen.createdAt) latest.set(a.questionId, a);
  }
  const counted = [...latest.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, WEAKEST.recent);
  if (counted.length < WEAKEST.minAnswers) return null;
  const mean = (d: ScoreDimension) => counted.reduce((sum, a) => sum + a.scores[d], 0) / counted.length;
  const dimension = SCORE_DIMENSIONS.reduce((worst, d) => (mean(d) < mean(worst) ? d : worst));
  if (mean(dimension) >= SCORE_MAX) return null;
  const questionIds = counted
    .filter((a) => a.scores[dimension] < SCORE_MAX)
    .sort((a, b) => a.scores[dimension] - b.scores[dimension] || b.createdAt.localeCompare(a.createdAt))
    .slice(0, WEAKEST.questions)
    .map((a) => a.questionId);
  return { dimension, average: Math.round(mean(dimension) * 10) / 10, answers: counted.length, questionIds };
}
