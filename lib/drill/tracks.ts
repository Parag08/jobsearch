import type { DrillQuestion } from "./plan";
import { STAGES, type DrillStage } from "./stages";
import { STARTERS } from "./pool";

export const DRILL_TRACKS = ["general", "engineering", "leadership", "career-change"] as const;
export type DrillTrack = (typeof DRILL_TRACKS)[number];

export interface TrackSpec {
  id: DrillTrack;
  name: string;
  tagline: string;
  /** Short coaching context passed to the evaluator so feedback fits this persona. */
  coachingHint: string;
  /** Optional stage-specific shape hints overriding the default template. */
  templates?: Partial<Record<DrillStage, string>>;
  /** Starter questions for this track (general uses the canonical STARTERS). */
  starters: DrillQuestion[];
}

const mk = (track: DrillTrack, id: string, stage: DrillStage, text: string): DrillQuestion => ({
  id: `drill-track:${track}:${id}`,
  stage,
  text,
  modelAnswer: null,
  source: "starter",
});

export const TRACKS: Record<DrillTrack, TrackSpec> = {
  general: {
    id: "general",
    name: "General & Operator",
    tagline: "Crisp, answer-first structure for PM, consulting, and business roles.",
    coachingHint: "Evaluate for crisp, executive-ready, answer-first communication.",
    starters: STARTERS,
  },
  engineering: {
    id: "engineering",
    name: "Engineering & Tech",
    tagline: "Trade-offs, system constraints, debugging stories, and technical clarity.",
    coachingHint: "The candidate is interviewing for a technical / software engineering role. Reward clear constraints, concrete trade-offs, and failure modes over business buzzwords.",
    templates: {
      probe: 'Direct answer → "Two trade-offs" → what you chose and why → what you gave up → stop.',
      scenario: 'High-level approach in one line → "Three parts" (bottleneck, design choice, rollout) → main failure mode to watch → stop.',
    },
    starters: [
      mk("engineering", "h1", "headline", "In one sentence: what kind of systems do you build?"),
      mk("engineering", "h2", "headline", "In one sentence: what is the hardest technical bug you have solved?"),
      mk("engineering", "h3", "headline", "In one sentence: how do you decide when to pay down tech debt?"),
      mk("engineering", "h4", "headline", "In one sentence: why are you looking for your next engineering role?"),
      mk("engineering", "h5", "headline", "In one sentence: what makes a code review actually useful?"),
      mk("engineering", "p1", "probe", "What technical trade-off did you make, and what did you give up?"),
      mk("engineering", "p2", "probe", "What did you personally design or code versus the rest of the team?"),
      mk("engineering", "p3", "probe", "How did you verify the fix worked in production?"),
      mk("engineering", "p4", "probe", "If traffic grew 10x tomorrow, what would break first?"),
      mk("engineering", "s1", "story", "Tell me about a production incident or outage you helped resolve."),
      mk("engineering", "s2", "story", "Tell me about a time you pushed back on a technical decision or architecture."),
      mk("engineering", "s3", "story", "Tell me about a system you built or refactored that measurably improved reliability or speed."),
      mk("engineering", "c1", "scenario", "Latency on a core API doubled after a release, but error rates are flat. How do you investigate and mitigate?"),
      mk("engineering", "c2", "scenario", "Product wants a feature in two weeks that requires bypassing your normal data model. How do you handle it?"),
      mk("engineering", "c3", "scenario", "A downstream service you depend on is flaky and causing timeouts for your users. What do you design?"),
    ],
  },
  leadership: {
    id: "leadership",
    name: "Leadership & Exec",
    tagline: "Org alignment, coaching, pushback, and high-stakes decisions.",
    coachingHint: "The candidate is interviewing for a people-leadership or senior management role. Reward ownership, clarity on stakeholder trade-offs, and concise executive framing.",
    templates: {
      story: "Outcome and scope up front → organisational tension → your call and alignment move → how you executed in three beats → what changed permanently.",
      scenario: 'Strategic stance in one line → "Three moves" (align, sequence, measure) → biggest org risk → stop.',
    },
    starters: [
      mk("leadership", "h1", "headline", "In one sentence: what is your management philosophy?"),
      mk("leadership", "h2", "headline", "In one sentence: what kind of team do you build best?"),
      mk("leadership", "h3", "headline", "In one sentence: how do you handle an underperforming senior teammate?"),
      mk("leadership", "h4", "headline", "In one sentence: what is the toughest call you made in the last year?"),
      mk("leadership", "h5", "headline", "In one sentence: how do you earn trust with a new executive peer?"),
      mk("leadership", "p1", "probe", "Who disagreed with you, and how did you bring them along or commit anyway?"),
      mk("leadership", "p2", "probe", "What did you delegate versus keep on your own plate, and why?"),
      mk("leadership", "p3", "probe", "How did you know the team was actually aligned, not just nodding?"),
      mk("leadership", "p4", "probe", "What would you coach your past self to do differently?"),
      mk("leadership", "s1", "story", "Tell me about a time you turned around a struggling team or stalled initiative."),
      mk("leadership", "s2", "story", "Tell me about a time you had to deliver an unpopular decision from leadership to your team."),
      mk("leadership", "s3", "story", "Tell me about someone you coached or grew into a bigger role."),
      mk("leadership", "c1", "scenario", "Two of your peer directors have conflicting roadmaps that block your Q3 goal. How do you resolve it?"),
      mk("leadership", "c2", "scenario", "You inherit a high-burnout team with missed commitments and low trust from leadership. What are your first 30 days?"),
      mk("leadership", "c3", "scenario", "Your budget is cut 20% mid-year while targets stay flat. How do you replan and communicate?"),
    ],
  },
  "career-change": {
    id: "career-change",
    name: "Career Pivot & Early Career",
    tagline: "Bridging gaps honestly, transferable stories, and clear narrative.",
    coachingHint: "The candidate is pivoting roles or early in their career. Be encouraging while keeping answers crisp; reward honest framing of transferable skills without overclaiming.",
    templates: {
      headline: "One clear sentence connecting your past experience to where you're heading. Then stop.",
      story: "Outcome up front → context → what you learned or did → three clear steps → why it transfers to this role.",
    },
    starters: [
      mk("career-change", "h1", "headline", "In one sentence: why are you making this career move now?"),
      mk("career-change", "h2", "headline", "In one sentence: what transferable strength do you bring from your past work?"),
      mk("career-change", "h3", "headline", "In one sentence: what kind of problems do you want to work on next?"),
      mk("career-change", "h4", "headline", "In one sentence: what is one skill you are actively building right now?"),
      mk("career-change", "h5", "headline", "In one sentence: what proves you can ramp up quickly in a new domain?"),
      mk("career-change", "p1", "probe", "Why should we bet on you over someone who already has this exact title?"),
      mk("career-change", "p2", "probe", "What is the biggest gap you would need to close in your first 90 days?"),
      mk("career-change", "p3", "probe", "What concrete steps have you already taken toward this field?"),
      mk("career-change", "p4", "probe", "What part of your previous role do you want to leave behind, and why?"),
      mk("career-change", "s1", "story", "Tell me about a time you stepped into an unfamiliar area and delivered results."),
      mk("career-change", "s2", "story", "Tell me about a project that first convinced you to pursue this direction."),
      mk("career-change", "s3", "story", "Tell me about a time you made a mistake while learning something new and recovered."),
      mk("career-change", "c1", "scenario", "You join a new team and realize the brief you were given is missing key context. What do you do in week one?"),
      mk("career-change", "c2", "scenario", "A stakeholder questions whether you have enough domain background for a project. How do you respond?"),
      mk("career-change", "c3", "scenario", "You have two competing priorities with tight deadlines and no clear playbook. How do you decide what to tackle first?"),
    ],
  },
};

export function isDrillTrack(v: unknown): v is DrillTrack {
  return typeof v === "string" && (DRILL_TRACKS as readonly string[]).includes(v);
}

/** Resolve the stage shape template for a given track, falling back to the base stage template. */
export function templateFor(stage: DrillStage, track: DrillTrack = "general"): string {
  return TRACKS[track].templates?.[stage] ?? STAGES[stage].template;
}

/** Find any built-in starter question across all tracks by id. */
export function findTrackStarter(id: string): DrillQuestion | undefined {
  for (const t of DRILL_TRACKS) {
    const hit = TRACKS[t].starters.find((q) => q.id === id);
    if (hit) return hit;
  }
  return undefined;
}
