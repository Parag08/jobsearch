import { STAGES, type ClosedReason, type Stage } from "../types";

/**
 * What happened to a closed application (roadmap V1): how far it got, who ended it, and the
 * user's own notes. Typed by the user, never generated. Everything in Improve reads this.
 */
export const OUTCOME = { maxNoteChars: 2000 } as const;

export const CLOSED_BY = ["me", "them", "nobody"] as const;
export type ClosedBy = (typeof CLOSED_BY)[number];

/** The stages an application can have reached before it closed. */
export const REACHABLE: Stage[] = STAGES.filter((s) => s !== "closed");

export interface Outcome {
  /** null = not known. */
  reachedStage: Stage | null;
  closedBy: ClosedBy;
  notes: string;
}

export type ParsedOutcome = { ok: true; outcome: Outcome } | { ok: false; reason: string };

export function parseOutcome(input: { reachedStage: string; closedBy: string; notes: string }): ParsedOutcome {
  const reached = input.reachedStage === "" ? null : REACHABLE.find((s) => s === input.reachedStage);
  if (reached === undefined) return { ok: false, reason: "Pick the stage it reached." };
  const closedBy = CLOSED_BY.find((c) => c === input.closedBy);
  if (!closedBy) return { ok: false, reason: "Pick who ended it." };
  const notes = input.notes.trim();
  if (notes.length > OUTCOME.maxNoteChars) return { ok: false, reason: `Keep the notes under ${OUTCOME.maxNoteChars} characters.` };
  return { ok: true, outcome: { reachedStage: reached, closedBy, notes } };
}

export function defaultClosedBy(reason: ClosedReason): ClosedBy {
  return reason === "lost" ? "them" : reason === "ghosted" ? "nobody" : "me";
}

/** The stage an application was in when it last closed, from its stage history; null when the history cannot say. */
export function reachedFromEvents(
  events: { applicationId: string; from: Stage | null; to: Stage; at: string }[],
  applicationId: string,
): Stage | null {
  const closes = events.filter((e) => e.applicationId === applicationId && e.to === "closed");
  const last = closes.reduce<(typeof closes)[number] | null>((best, e) => (best === null || e.at >= best.at ? e : best), null);
  return last?.from ?? null;
}
