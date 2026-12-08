import type { DrillAttempt } from "./progress";
import { DRILL_STAGES, STAGES, type DrillStage } from "./stages";

/** A question the drill can ask: the user's own (tagged `drill:<stage>`) or a starter one. */
export interface DrillQuestion {
  id: string;
  stage: DrillStage;
  text: string;
  modelAnswer: string | null;
  source: "mine" | "starter";
}

export interface LessonStage {
  stage: DrillStage;
  questions: DrillQuestion[];
  /** Question ids answered at least once today. */
  answered: string[];
  complete: boolean;
}

export interface Lesson {
  day: string;
  stages: LessonStage[];
  /** The first stage not complete, or null when the whole lesson is done. */
  current: DrillStage | null;
}

/**
 * The pool for a stage: the user's own questions when they have any for it, else the starters.
 * A user who adds two of their own headline questions gets only those two - their own words
 * beat generic ones - and the lesson asks fewer questions that day.
 */
export function stagePool(stage: DrillStage, mine: DrillQuestion[], starters: DrillQuestion[]): DrillQuestion[] {
  const own = mine.filter((q) => q.stage === stage);
  return own.length ? own : starters.filter((q) => q.stage === stage);
}

/**
 * Today's lesson. Questions already answered today stay (so a reload never reshuffles), then
 * the rest are filled weakest first: never asked, then lowest latest score, then longest ago.
 * Only answers from before today decide the order, so it is stable through the day.
 */
export function buildLesson(mine: DrillQuestion[], starters: DrillQuestion[], attempts: DrillAttempt[], today: string): Lesson {
  const past = attempts.filter((a) => a.day < today).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const todays = attempts.filter((a) => a.day === today).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const latest = new Map<string, { score: number; at: string }>();
  for (const a of past) if (!latest.has(a.questionId)) latest.set(a.questionId, { score: a.score, at: a.createdAt });

  const stages = DRILL_STAGES.map((stage): LessonStage => {
    const pool = stagePool(stage, mine, starters);
    const stageToday = todays.filter((a) => a.stage === stage);
    const answeredIds = [...new Set(stageToday.map((a) => a.questionId))];
    // Today's answered questions stay even when the pool changed since (a first question of the
    // user's own replaces the starters): from any source, else rebuilt from the answer's snapshot.
    const known = [...mine, ...starters];
    const kept = answeredIds.map((id): DrillQuestion => known.find((q) => q.id === id) ?? snapshot(stageToday.find((a) => a.questionId === id)!));
    const rest = pool
      .filter((q) => !answeredIds.includes(q.id))
      .map((q, i) => ({ q, i, l: latest.get(q.id) }))
      .sort((a, b) => {
        if (!a.l !== !b.l) return a.l ? 1 : -1; // never asked first
        if (a.l && b.l && a.l.score !== b.l.score) return a.l.score - b.l.score;
        if (a.l && b.l && a.l.at !== b.l.at) return a.l.at.localeCompare(b.l.at);
        return a.i - b.i;
      })
      .map((x) => x.q);
    const questions = [...kept, ...rest].slice(0, Math.max(STAGES[stage].questions, kept.length));
    const answered = questions.filter((q) => answeredIds.includes(q.id)).map((q) => q.id);
    return { stage, questions, answered, complete: questions.length > 0 && answered.length >= questions.length };
  });
  const current = stages.find((s) => !s.complete && s.questions.length > 0)?.stage ?? null;
  return { day: today, stages, current };
}

const snapshot = (a: DrillAttempt): DrillQuestion => ({
  id: a.questionId,
  stage: a.stage,
  text: a.question,
  modelAnswer: null,
  source: a.questionId.startsWith("custom:") ? "mine" : "starter",
});

/** The next unanswered question of a stage, or null. */
export function nextQuestion(stage: LessonStage): DrillQuestion | null {
  return stage.questions.find((q) => !stage.answered.includes(q.id)) ?? null;
}
