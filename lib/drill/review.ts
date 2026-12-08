import type { DrillAttempt } from "./progress";
import { weakestCheck } from "./progress";
import { CHECK_LABELS, STAGES, type CheckKey, type DrillStage } from "./stages";

/** The feedback shown when a stage is finished (interview_drill_reviews, migration 0032). */
export interface StageReview {
  stage: DrillStage;
  /** Rules: average of each question's best score today, and how many redos went up. */
  average: number;
  redosImproved: number;
  redos: number;
  weakest: { key: CheckKey; missed: number; of: number } | null;
  /** Model: what went well, the pattern behind the misses, and the one focus for the next stage. */
  wentWell: string;
  pattern: string;
  focus: string;
}

export interface ReviewNumbers {
  average: number;
  redosImproved: number;
  redos: number;
  weakest: StageReview["weakest"];
}

/** Everything the review can say by rules alone. */
export function reviewNumbers(attempts: DrillAttempt[]): ReviewNumbers {
  const byQ = new Map<string, DrillAttempt[]>();
  for (const a of [...attempts].sort((x, y) => x.createdAt.localeCompare(y.createdAt))) byQ.set(a.questionId, [...(byQ.get(a.questionId) ?? []), a]);
  const best = [...byQ.values()].map((tries) => Math.max(...tries.map((t) => t.score)));
  let redos = 0;
  let redosImproved = 0;
  for (const tries of byQ.values())
    for (let i = 1; i < tries.length; i++) {
      redos++;
      if (tries[i].score > tries[i - 1].score) redosImproved++;
    }
  const average = best.length ? Math.round((best.reduce((a, b) => a + b, 0) / best.length) * 10) / 10 : 0;
  return { average, redos, redosImproved, weakest: weakestCheck(attempts) };
}

/** A compact brief of the stage's answers: ids and verdicts, the first 300 characters of each answer. */
export function buildReviewPrompt(stage: DrillStage, attempts: DrillAttempt[], nextStage: DrillStage | null): string {
  const spec = STAGES[stage];
  const lines = attempts.map((a, i) => {
    const missed = a.checks.filter((c) => !c.pass).map((c) => CHECK_LABELS[c.key]);
    return `${i + 1}. Q: ${a.question}\n   Try ${a.attempt}, ${a.score}/5, ${a.seconds ?? "?"}s, ${a.fillers} fillers. Missed: ${missed.join("; ") || "nothing"}.\n   Said: "${a.transcript.slice(0, 300)}"`;
  });
  return [
    `A candidate just finished the "${spec.name}" stage of a speaking drill (${spec.goal} Shape: ${spec.template}).`,
    lines.join("\n"),
    `Write their stage feedback, warm but specific, each field one or two sentences, quoting their words where it helps:`,
    `wentWell: what they did well in this stage.`,
    `pattern: the one habit behind most of the misses.`,
    nextStage
      ? `focus: the one thing to do in the next stage (${STAGES[nextStage].name}: ${STAGES[nextStage].goal}).`
      : `focus: the one thing to carry into tomorrow's drill.`,
    'Reply with JSON only: {"wentWell":"...","pattern":"...","focus":"..."}',
  ].join("\n\n");
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, 500) : "");

export function parseReview(raw: unknown, stage: DrillStage, numbers: ReviewNumbers): StageReview {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const r = { wentWell: text(o.wentWell), pattern: text(o.pattern), focus: text(o.focus) };
  if (!r.focus) throw new Error("The review had no focus.");
  return { stage, ...numbers, ...r };
}

/** The review without a model (no provider, or it failed): built from the checks alone. */
export function rulesReview(stage: DrillStage, attempts: DrillAttempt[]): StageReview {
  const n = reviewNumbers(attempts);
  const passed = new Map<CheckKey, number>();
  for (const a of attempts) for (const c of a.checks) if (c.pass) passed.set(c.key, (passed.get(c.key) ?? 0) + 1);
  const strong = [...passed.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    stage,
    ...n,
    wentWell: strong ? `${CHECK_LABELS[strong[0]]}: you got it on ${strong[1]} of ${attempts.length} answers.` : "You finished the stage.",
    pattern: n.weakest ? `Most often missed: ${CHECK_LABELS[n.weakest.key].toLowerCase()} (${n.weakest.missed} of ${n.weakest.of}).` : "Nothing missed more than once.",
    focus: n.weakest ? `Next stage, watch one thing: ${CHECK_LABELS[n.weakest.key].toLowerCase()}.` : "Keep the same shape in the next stage.",
  };
}
