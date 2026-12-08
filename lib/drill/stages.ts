/**
 * The daily drill (docs/DRILL.md): one lesson a day, four stages that build on each other.
 * Every answer is spoken and checked against the same structure: answer first, say the count,
 * points that don't overlap, land and stop. Each stage practises one shape of answer.
 */

export const DRILL_STAGES = ["headline", "probe", "story", "scenario"] as const;
export type DrillStage = (typeof DRILL_STAGES)[number];

export const CHECK_KEYS = ["headline", "short", "count", "overlap", "result", "facts", "risk", "land"] as const;
export type CheckKey = (typeof CHECK_KEYS)[number];

export interface StageSpec {
  id: DrillStage;
  /** Shown on the path: "Headline". */
  name: string;
  /** What the stage trains, one line. */
  goal: string;
  /** The shape to say, shown on the question card. */
  template: string;
  /** Target answer length in seconds, [low, high]. */
  seconds: [number, number];
  /** Questions in one day's lesson. */
  questions: number;
  /** The checks this stage is scored on, in the order they are shown. */
  checks: CheckKey[];
}

export const STAGES: Record<DrillStage, StageSpec> = {
  headline: {
    id: "headline",
    name: "Headline",
    goal: "Answer in one sentence, then stop.",
    template: "One sentence that answers the exact question. Nothing else.",
    seconds: [3, 12],
    questions: 4,
    checks: ["headline", "short", "land"],
  },
  probe: {
    id: "probe",
    name: "Probe",
    goal: "Short, direct answers to follow-up questions.",
    template: "Answer → \"Two reasons\" → each reason → trade-off → stop. Don't retell the story.",
    seconds: [20, 40],
    questions: 3,
    checks: ["headline", "count", "overlap", "land"],
  },
  story: {
    id: "story",
    name: "Story",
    goal: "Tell your stories result first, with the right numbers.",
    template: "Result with its number → problem → my decision and why → how, in three things → lesson.",
    seconds: [60, 90],
    questions: 2,
    checks: ["result", "count", "facts", "land"],
  },
  scenario: {
    id: "scenario",
    name: "Scenario",
    goal: "Think out loud with structure on a customer problem.",
    template: "My approach in one line → \"Three steps\" → what I'd do in each → the risk I'd watch → one line from my experience.",
    seconds: [60, 90],
    questions: 1,
    checks: ["headline", "count", "risk", "land"],
  },
};

/** The plain label for each check, shown on the result card and in reviews. */
export const CHECK_LABELS: Record<CheckKey, string> = {
  headline: "First sentence answers the question",
  short: "One sentence, no add-ons",
  count: "Says the count, three points or fewer",
  overlap: "Points don't overlap",
  result: "Result and its number up front",
  facts: "Numbers and facts right, nothing invented",
  risk: "Names the risk to watch",
  land: "Lands with one \"so\" line, then stops",
};

/** The tag that puts one of the user's own questions into a stage: `drill:<stage>`. */
export const DRILL_TAG_PREFIX = "drill:";

export function stageOfTag(tag: string | null | undefined): DrillStage | null {
  if (!tag || !tag.startsWith(DRILL_TAG_PREFIX)) return null;
  const s = tag.slice(DRILL_TAG_PREFIX.length);
  return (DRILL_STAGES as readonly string[]).includes(s) ? (s as DrillStage) : null;
}

export function isDrillStage(s: unknown): s is DrillStage {
  return typeof s === "string" && (DRILL_STAGES as readonly string[]).includes(s);
}
