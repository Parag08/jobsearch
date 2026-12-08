import starters from "../../data/interview/drill-starters.json";
import type { DrillQuestion } from "./plan";
import { isDrillStage, stageOfTag } from "./stages";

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
