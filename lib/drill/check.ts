import { inventedQuantities } from "./quantities";
import { CHECK_LABELS, STAGES, type CheckKey, type DrillStage } from "./stages";
import { TRACKS, templateFor, type DrillTrack } from "./tracks";

/** Answers longer than this are cut before they reach the model (a 3-minute ramble is ~500 words). */
export const MAX_TRANSCRIPT_CHARS = 6000;

export interface CheckInput {
  stage: DrillStage;
  question: string;
  transcript: string;
  seconds: number | null;
  fillers: number;
  /** The user's model answer for the question, if any: facts to compare with, never to copy into the rewrite. */
  modelAnswer: string | null;
  /** The previous try at this question today, when this is a redo, and the fix it was given. */
  previous: { transcript: string; fix: string; score: number } | null;
  /** Optional persona track so coaching fits the user's interview context. */
  track?: DrillTrack;
}

export interface CheckResult {
  checks: { key: CheckKey; pass: boolean; note: string }[];
  score: number;
  fix: string;
  rewrite: string | null;
  /** One line comparing with the previous try; empty on a first try. */
  progress: string;
}

const lengthNote = (stage: DrillStage, seconds: number | null): string => {
  if (seconds === null) return "Length: not timed.";
  const [lo, hi] = STAGES[stage].seconds;
  const where = seconds < lo ? "short" : seconds > hi ? "long" : "on target";
  return `Length: ${seconds}s (target ${lo}-${hi}s, ${where}).`;
};

/** One compact prompt per answer. The model judges structure only; code counts time and fillers. */
export function buildCheckPrompt(i: CheckInput): string {
  const spec = STAGES[i.stage];
  const track = i.track ?? "general";
  const checks = spec.checks.map((k) => `- "${k}": ${CHECK_LABELS[k]}`).join("\n");
  return [
    "You coach a candidate who knows their material but is not yet articulate in interviews. They answered out loud; this is the speech-to-text transcript, so ignore transcription slips and judge structure and clarity.",
    track !== "general" ? `Coaching context (${TRACKS[track].name}): ${TRACKS[track].coachingHint}` : "",
    `Stage: ${spec.name}. Target shape: ${templateFor(i.stage, track)}`,
    `Question: ${i.question}`,
    `Answer: """${i.transcript.slice(0, MAX_TRANSCRIPT_CHARS)}"""`,
    `${lengthNote(i.stage, i.seconds)} Filler words: ${i.fillers}.`,
    i.modelAnswer ? `Their own model answer, for checking facts and numbers only: """${i.modelAnswer.slice(0, 3000)}"""` : "",
    i.previous ? `This is a redo. Previous try scored ${i.previous.score}/5 and was told: "${i.previous.fix}". Previous transcript: """${i.previous.transcript.slice(0, 2000)}"""` : "",
    `Judge each check, quoting their words in the note (one sentence each):\n${checks}`,
    "Score 1-5 for structure and clarity: 5 = an interviewer would get the answer in the first sentence and could repeat the points; 3 = the content is there but they had to dig; 1 = no answer to the question.",
    "fix: the ONE change that would most improve the next try, as an instruction they can act on immediately (under 25 words).",
    "rewrite: their answer restructured into the target shape, spoken style, using ONLY what they said. Do not add any fact, number or name they did not say.",
    i.previous ? "progress: one sentence on whether the previous fix was applied." : 'progress: "".',
    'Reply with JSON only: {"checks":[{"key":"...","pass":true,"note":"..."}],"score":3,"fix":"...","rewrite":"...","progress":"..."}',
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** A rewrite that states a quantity the candidate never said is dropped: it would teach them a wrong fact. */
export function rewriteIsGrounded(rewrite: string, transcript: string): boolean {
  return inventedQuantities(rewrite, transcript).length === 0;
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Parse the model's reply into exactly the stage's checks; a missing check counts as not passed. */
export function parseCheck(raw: unknown, stage: DrillStage, transcript: string): CheckResult {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const given = Array.isArray(o.checks) ? (o.checks as Record<string, unknown>[]) : [];
  const checks = STAGES[stage].checks.map((key) => {
    const c = given.find((g) => g && g.key === key);
    return { key, pass: c?.pass === true, note: text(c?.note, 400) };
  });
  const n = Number(o.score);
  if (!Number.isFinite(n)) throw new Error("The check had no score.");
  const fix = text(o.fix, 300);
  if (!fix) throw new Error("The check had no fix.");
  const rw = text(o.rewrite, 2500);
  return {
    checks,
    score: Math.max(1, Math.min(5, Math.round(n))),
    fix,
    rewrite: rw && rewriteIsGrounded(rw, transcript) ? rw : null,
    progress: text(o.progress, 300),
  };
}
