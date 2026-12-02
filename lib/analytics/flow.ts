import type { ClosedReason, Stage } from "../types";
import type { StageEvent } from "../repos/stage-events";

/**
 * Pipeline analytics (Overview › Analytics, docs/DESIGN.md section 5). Rules only, no model.
 *
 * Every application that was ever applied for is placed at the FURTHEST level it reached,
 * from its stage history (migration 0027) and its current stage, and given how it ended
 * there. A stage can move back (pipeline.canTransition); the furthest one still counts.
 *
 *   level 0 applied · 1 shortlisted (screening) · 2 interviewed (interview)
 *   3 final round (case) · 4 offer (offer, negotiation)
 *
 * Rejected = closed as lost; no reply = closed as ghosted, or open with no move for the
 * no-reply setting's days (unset = never); withdrawn = closed as withdrawn; waiting = open.
 * A close the history only knows from the migration's backfill has no "from" stage: it is
 * counted where the history last saw it (usually applied) and flagged `stopUnknown`.
 */

export const LEVELS = ["applied", "shortlisted", "interviewed", "finalRound", "offer"] as const;
export type Level = 0 | 1 | 2 | 3 | 4;
export type Outcome = "offer" | "rejected" | "noReply" | "withdrawn" | "waiting";
export type Channel = "referral" | "careers" | "board" | "unknown";

const LEVEL_OF: Partial<Record<Stage, Level>> = { applied: 0, screening: 1, interview: 2, case: 3, offer: 4, negotiation: 4 };

export interface FlowApp {
  id: string;
  stage: Stage;
  closedReason: ClosedReason | null;
  appliedAt: string | null;
  referralContactId: string | null;
  applyUrl?: string | null;
}

export interface FlowOptions {
  /** ISO date. */
  today: string;
  /** Only applications started on or after this ISO date. */
  since?: string;
  /** Open and unmoved this many days = no reply. Unset: an open application is always waiting. */
  noReplyDays?: number;
  /** Hosts (and their subdomains) that are job boards rather than the company's own page. */
  jobBoardHosts: readonly string[];
}

export interface FlowEntry {
  id: string;
  level: Level;
  outcome: Outcome;
  /** ISO date it entered the flow: applied, else its first recorded move. */
  start: string;
  stopUnknown: boolean;
  channel: Channel;
}

export interface Band {
  /** `<level>-next` or `<level>-<outcome>`. */
  id: string;
  level: Level;
  to: "next" | Exclude<Outcome, "offer">;
  count: number;
  ids: string[];
}

export interface FlowTotals {
  applied: number;
  shortlisted: number;
  interviewed: number;
  finalRound: number;
  offers: number;
  rejected: number;
  noReply: number;
  waiting: number;
  withdrawn: number;
}

export interface ChannelRow {
  channel: Channel;
  applied: number;
  shortlisted: number;
  interviewed: number;
}

export interface PipelineFlow {
  entries: FlowEntry[];
  bands: Band[];
  totals: FlowTotals;
  /** Median days from applying: first reply of any kind, first interview, offer. Null = nothing recorded. */
  timing: { firstReply: number | null; firstInterview: number | null; offer: number | null };
  channels: ChannelRow[];
  unknownStops: number;
}

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

export function channelOf(app: Pick<FlowApp, "referralContactId" | "applyUrl">, jobBoardHosts: readonly string[]): Channel {
  if (app.referralContactId) return "referral";
  if (!app.applyUrl) return "unknown";
  let host: string;
  try {
    host = new URL(app.applyUrl).hostname.toLowerCase();
  } catch {
    return "unknown";
  }
  return jobBoardHosts.some((b) => host === b || host.endsWith(`.${b}`)) ? "board" : "careers";
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

function outcomeOf(app: FlowApp, level: Level, lastMove: string, opts: FlowOptions): Outcome {
  if (level === 4 || app.closedReason === "won") return "offer";
  if (app.stage === "closed") {
    if (app.closedReason === "ghosted") return "noReply";
    if (app.closedReason === "withdrawn") return "withdrawn";
    return "rejected";
  }
  return opts.noReplyDays !== undefined && days(lastMove, opts.today) >= opts.noReplyDays ? "noReply" : "waiting";
}

const BAND_ORDER: Band["to"][] = ["next", "rejected", "noReply", "withdrawn", "waiting"];

export function pipelineFlow(apps: FlowApp[], events: StageEvent[], opts: FlowOptions): PipelineFlow {
  const byApp = new Map<string, StageEvent[]>();
  for (const e of events) byApp.set(e.applicationId, [...(byApp.get(e.applicationId) ?? []), e]);

  const entries: FlowEntry[] = [];
  const firstReply: number[] = [];
  const firstInterview: number[] = [];
  const offer: number[] = [];

  for (const app of apps) {
    const evs = (byApp.get(app.id) ?? []).slice().sort((a, b) => a.at.localeCompare(b.at));
    const levels: number[] = [];
    if (app.appliedAt) levels.push(0);
    if (app.stage !== "closed" && LEVEL_OF[app.stage] !== undefined) levels.push(LEVEL_OF[app.stage]!);
    for (const e of evs) {
      for (const s of [e.from, e.to]) if (s && LEVEL_OF[s] !== undefined) levels.push(LEVEL_OF[s]!);
    }
    if (!levels.length) continue;
    const level = Math.max(...levels) as Level;
    const start = app.appliedAt ?? evs.find((e) => LEVEL_OF[e.to] !== undefined || e.to === "closed")?.at;
    if (!start || (opts.since && start < opts.since)) continue;

    const lastMove = evs.length ? evs[evs.length - 1]!.at : start;
    const stopUnknown = app.stage === "closed" && !evs.some((e) => e.to === "closed" && e.from !== null);
    entries.push({ id: app.id, level, outcome: outcomeOf(app, level, lastMove > start ? lastMove : start, opts), start, stopUnknown, channel: channelOf(app, opts.jobBoardHosts) });

    if (app.appliedAt) {
      const seen = evs.filter((e) => !e.backfilled && e.at >= app.appliedAt!);
      const reply = seen.find((e) => e.to === "closed" || (LEVEL_OF[e.to] ?? 0) >= 1);
      const intv = seen.find((e) => (LEVEL_OF[e.to] ?? 0) >= 2);
      const off = seen.find((e) => LEVEL_OF[e.to] === 4);
      if (reply) firstReply.push(days(app.appliedAt, reply.at));
      if (intv) firstInterview.push(days(app.appliedAt, intv.at));
      if (off) offer.push(days(app.appliedAt, off.at));
    }
  }

  const bands: Band[] = [];
  for (const level of [0, 1, 2, 3] as Level[]) {
    for (const to of BAND_ORDER) {
      const ids = entries.filter((e) => (to === "next" ? e.level > level : e.level === level && e.outcome === to)).map((e) => e.id);
      if (ids.length) bands.push({ id: `${level}-${to}`, level, to, count: ids.length, ids });
    }
  }

  const count = (f: (e: FlowEntry) => boolean) => entries.filter(f).length;
  const totals: FlowTotals = {
    applied: entries.length,
    shortlisted: count((e) => e.level >= 1),
    interviewed: count((e) => e.level >= 2),
    finalRound: count((e) => e.level >= 3),
    offers: count((e) => e.level >= 4),
    rejected: count((e) => e.outcome === "rejected"),
    noReply: count((e) => e.outcome === "noReply"),
    waiting: count((e) => e.outcome === "waiting"),
    withdrawn: count((e) => e.outcome === "withdrawn"),
  };

  const channels = (["referral", "careers", "board", "unknown"] as Channel[])
    .map((channel) => {
      const mine = entries.filter((e) => e.channel === channel);
      return { channel, applied: mine.length, shortlisted: mine.filter((e) => e.level >= 1).length, interviewed: mine.filter((e) => e.level >= 2).length };
    })
    .filter((c) => c.applied > 0);

  return {
    entries,
    bands,
    totals,
    timing: { firstReply: median(firstReply), firstInterview: median(firstInterview), offer: median(offer) },
    channels,
    unknownStops: count((e) => e.stopUnknown),
  };
}

/** Monday of the week holding an ISO date (UTC). */
function monday(date: string): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Starts per Monday week, from `since` (else the first start) to this week; empty weeks included. */
export function weeklyApplied(starts: string[], today: string, o: { since?: string; maxWeeks?: number } = {}): { week: string; count: number }[] {
  const first = o.since ?? [...starts].sort()[0];
  if (!first) return [];
  const counts = new Map<string, number>();
  for (const s of starts) counts.set(monday(s), (counts.get(monday(s)) ?? 0) + 1);
  const out: { week: string; count: number }[] = [];
  const end = monday(today);
  for (let w = monday(first); w <= end; w = new Date(Date.parse(w) + 7 * DAY).toISOString().slice(0, 10)) {
    out.push({ week: w, count: counts.get(w) ?? 0 });
  }
  return o.maxWeeks ? out.slice(-o.maxWeeks) : out;
}
