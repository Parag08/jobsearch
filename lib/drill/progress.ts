import { DRILL_STAGES, STAGES, type CheckKey, type DrillStage } from "./stages";

/** One checked answer (interview_drill_attempts, migration 0032). Dates are the user's local day. */
export interface DrillAttempt {
  id: string;
  day: string;
  stage: DrillStage;
  questionId: string;
  question: string;
  attempt: number;
  transcript: string;
  seconds: number | null;
  words: number;
  fillers: number;
  checks: { key: CheckKey; pass: boolean; note: string }[];
  score: number;
  fix: string;
  rewrite: string | null;
  xp: number;
  createdAt: string;
}

/** XP for one answer: 2 per point of score, plus a bonus when a redo beats the first try. */
export const XP_PER_POINT = 2;
export const XP_REDO_BONUS = 5;
/** Finishing every question in a stage today. */
export const XP_STAGE_BONUS = 10;
/** The day's goal; a full lesson at an average of 3/5 reaches it. */
export const DAILY_GOAL_XP = 100;

export function xpFor(score: number, previousScore: number | null): number {
  const base = Math.max(0, Math.min(5, Math.round(score))) * XP_PER_POINT;
  return base + (previousScore !== null && score > previousScore ? XP_REDO_BONUS : 0);
}

/** Level thresholds per stage, on all-time stage XP (Duolingo-style: never goes down). */
export const LEVELS = [0, 40, 120, 250, 450, 700] as const;

export interface Level {
  level: number;
  xp: number;
  /** XP into the current level and the size of it; null at the top level. */
  into: number;
  span: number | null;
}

export function levelFor(xp: number): Level {
  let level = 0;
  for (let i = 0; i < LEVELS.length; i++) if (xp >= LEVELS[i]) level = i;
  const next = LEVELS[level + 1];
  return { level, xp, into: xp - LEVELS[level], span: next === undefined ? null : next - LEVELS[level] };
}

const addDays = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Consecutive days with at least one answer, ending today - or yesterday, so a streak is
 * not lost before today's lesson has started.
 */
export function streak(attempts: Pick<DrillAttempt, "day">[], today: string): { days: number; doneToday: boolean } {
  const days = new Set(attempts.map((a) => a.day));
  const doneToday = days.has(today);
  let cursor = doneToday ? today : addDays(today, -1);
  let n = 0;
  while (days.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return { days: n, doneToday };
}

/** The last `n` days ending today, oldest first, with the XP earned on each. */
export function week(attempts: Pick<DrillAttempt, "day" | "xp">[], today: string, n = 7): { day: string; xp: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(today, i - n + 1);
    return { day, xp: attempts.filter((a) => a.day === day).reduce((s, a) => s + a.xp, 0) };
  });
}

export interface StageProgress {
  stage: DrillStage;
  level: Level;
  /** Average score of the latest 10 answers, and of the 10 before them (null without enough). */
  recent: number | null;
  before: number | null;
  /** Questions whose latest score is 4 or more, out of the questions in the pool. */
  mastered: number;
  total: number;
}

const avg = (xs: number[]): number | null => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

/** All-time progress per stage. `pool` is how many questions each stage has. */
export function stageProgress(attempts: DrillAttempt[], pool: Record<DrillStage, string[]>): StageProgress[] {
  return DRILL_STAGES.map((stage) => {
    const mine = attempts.filter((a) => a.stage === stage).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const latest = new Map<string, number>();
    for (const a of mine) if (!latest.has(a.questionId)) latest.set(a.questionId, a.score);
    const ids = pool[stage];
    return {
      stage,
      level: levelFor(mine.reduce((s, a) => s + a.xp, 0)),
      recent: avg(mine.slice(0, 10).map((a) => a.score)),
      before: mine.length > 10 ? avg(mine.slice(10, 20).map((a) => a.score)) : null,
      mastered: ids.filter((id) => (latest.get(id) ?? 0) >= 4).length,
      total: ids.length,
    };
  });
}

/** XP earned today: every answer, plus the bonus for each stage whose lesson questions are all answered. */
export function dayXp(today: DrillAttempt[], completedStages: DrillStage[]): number {
  return today.reduce((s, a) => s + a.xp, 0) + completedStages.length * XP_STAGE_BONUS;
}

/** Which check failed most often in a set of answers, for the stage review and the path. */
export function weakestCheck(attempts: Pick<DrillAttempt, "checks">[]): { key: CheckKey; missed: number; of: number } | null {
  const tally = new Map<CheckKey, { missed: number; of: number }>();
  for (const a of attempts)
    for (const c of a.checks) {
      const t = tally.get(c.key) ?? { missed: 0, of: 0 };
      t.of++;
      if (!c.pass) t.missed++;
      tally.set(c.key, t);
    }
  let best: { key: CheckKey; missed: number; of: number } | null = null;
  for (const [key, t] of tally) if (t.missed > 0 && (!best || t.missed / t.of > best.missed / best.of)) best = { key, ...t };
  return best;
}

export { STAGES };
