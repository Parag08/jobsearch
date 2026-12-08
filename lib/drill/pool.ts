import starters from "../../data/interview/drill-starters.json";
import type { DrillQuestion } from "./plan";
import { isDrillStage, stageOfTag, type DrillStage } from "./stages";

/** Starter question ids are `drill-starter:<id>`; the user's own are `custom:<row id>`, like every typed question. */
export const STARTERS: DrillQuestion[] = starters.questions.flatMap((q) =>
  isDrillStage(q.stage) ? [{ id: `drill-starter:${q.id}`, stage: q.stage, text: q.text, modelAnswer: null, source: "starter" as const }] : [],
);

/** The user's own drill questions: typed or agent questions tagged `drill:<stage>`, with their model answer. */
export function myDrillQuestions(
  custom: { id: string; text: string; tag?: string | null }[],
  modelAnswers: { questionId: string; text: string }[],
): DrillQuestion[] {
  return custom.flatMap((c) => {
    const stage = stageOfTag(c.tag);
    if (!stage) return [];
    const id = `custom:${c.id}`;
    return [{ id, stage, text: c.text, modelAnswer: modelAnswers.find((m) => m.questionId === id)?.text ?? null, source: "mine" as const }];
  });
}

/**
 * Infer a drill stage for a prepared role question so users can drill for an upcoming
 * company interview without manually tagging every question.
 */
export function classifyRoleQuestion(text: string, group?: string | null): DrillStage {
  const lower = text.toLowerCase();
  const g = (group ?? "").toLowerCase();
  if (/tell me about a time|walk me through a (project|time)|describe a (situation|time|project)|give an example/.test(lower)) {
    return "story";
  }
  if (/how would you|imagine |suppose |what would you do if|design |architect |walk me through how you would/.test(lower) || /case|scenario|system|technical/.test(g)) {
    return "scenario";
  }
  if (/in one sentence|why this (role|company)|why are you|tell me about yourself|what do you do|elevator/.test(lower) || (text.length < 35 && !/trade-off|alternative|metric|differently|personally/.test(lower))) {
    return "headline";
  }
  return "probe";
}

/** Map an application's prepared role questions into drill questions with their model answers. */
export function roleDrillQuestions(
  roleQuestions: { id: string; text: string; group?: string | null }[],
  modelAnswers: { questionId: string; text: string }[],
): DrillQuestion[] {
  return roleQuestions.map((rq) => {
    const id = `role:${rq.id}`;
    return {
      id,
      stage: classifyRoleQuestion(rq.text, rq.group),
      text: rq.text,
      modelAnswer: modelAnswers.find((m) => m.questionId === id)?.text ?? null,
      source: "role" as const,
    };
  });
}
