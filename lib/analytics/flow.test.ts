import { describe, it, expect } from "vitest";
import type { StageEvent } from "../repos/stage-events";
import { channelOf, pipelineFlow, weeklyApplied, type FlowApp } from "./flow";

const BOARDS = ["linkedin.com", "jobstreet.com"];
const app = (id: string, over: Partial<FlowApp> = {}): FlowApp => ({
  id, stage: "applied", closedReason: null, appliedAt: "2026-09-01", referralContactId: null, applyUrl: null, ...over,
});
const ev = (applicationId: string, from: StageEvent["from"], to: StageEvent["to"], at: string, extra: Partial<StageEvent> = {}): StageEvent => ({
  applicationId, from, to, closedReason: null, at, backfilled: false, ...extra,
});
const opts = { today: "2026-12-01", jobBoardHosts: BOARDS };

describe("pipelineFlow", () => {
  it("places each application at the furthest stage it reached and how it ended there", () => {
    const apps = [
      app("a"), // still at applied
      app("b", { stage: "closed", closedReason: "lost" }),
      app("c", { stage: "interview" }),
      app("d", { stage: "closed", closedReason: "lost" }),
      app("e", { stage: "negotiation" }),
      app("f", { stage: "closed", closedReason: "ghosted" }),
      app("g", { stage: "closed", closedReason: "withdrawn" }),
      app("s", { stage: "saved", appliedAt: null }), // never applied: not in the flow
    ];
    const events = [
      ev("b", "applied", "closed", "2026-09-10", { closedReason: "lost" }),
      ev("c", "applied", "screening", "2026-09-08"), ev("c", "screening", "interview", "2026-09-20"),
      ev("d", "applied", "screening", "2026-09-05"), ev("d", "screening", "interview", "2026-09-15"),
      ev("d", "interview", "screening", "2026-09-16"), // moved back: the furthest still counts
      ev("d", "screening", "closed", "2026-09-30", { closedReason: "lost" }),
      ev("e", "applied", "offer", "2026-10-01"), ev("e", "offer", "negotiation", "2026-10-05"),
      ev("f", "applied", "closed", "2026-10-01", { closedReason: "ghosted" }),
      ev("g", "applied", "screening", "2026-09-04"), ev("g", "screening", "closed", "2026-09-06", { closedReason: "withdrawn" }),
    ];
    const f = pipelineFlow(apps, events, opts);
    const by = Object.fromEntries(f.entries.map((e) => [e.id, [e.level, e.outcome]]));
    expect(by).toEqual({
      a: [0, "waiting"], b: [0, "rejected"], c: [2, "waiting"], d: [2, "rejected"],
      e: [4, "offer"], f: [0, "noReply"], g: [1, "withdrawn"],
    });
    expect(f.totals).toEqual({ applied: 7, shortlisted: 4, interviewed: 3, finalRound: 1, offers: 1, rejected: 2, noReply: 1, waiting: 2, withdrawn: 1 });
  });

  it("builds bands that add up: every application leaves each stage exactly once", () => {
    const apps = [app("a"), app("b", { stage: "screening" }), app("c", { stage: "closed", closedReason: "lost" })];
    const events = [ev("b", "applied", "screening", "2026-09-10"), ev("c", "applied", "closed", "2026-09-12", { closedReason: "lost" })];
    const f = pipelineFlow(apps, events, opts);
    expect(f.bands.map((b) => [b.id, b.count, b.ids])).toEqual([
      ["0-next", 1, ["b"]],
      ["0-rejected", 1, ["c"]],
      ["0-waiting", 1, ["a"]],
      ["1-waiting", 1, ["b"]],
    ]);
  });

  it("calls an open application quiet past the no-reply setting, and never without it", () => {
    const apps = [app("old", { appliedAt: "2026-10-01" }), app("new", { appliedAt: "2026-11-25" })];
    const quiet = pipelineFlow(apps, [], { ...opts, noReplyDays: 30 });
    expect(quiet.entries.map((e) => [e.id, e.outcome])).toEqual([["old", "noReply"], ["new", "waiting"]]);
    expect(pipelineFlow(apps, [], opts).entries.every((e) => e.outcome === "waiting")).toBe(true);
  });

  it("dates quiet from the last move, not from applying", () => {
    const apps = [app("x", { stage: "interview", appliedAt: "2026-09-01" })];
    const events = [ev("x", "applied", "interview", "2026-11-20")];
    expect(pipelineFlow(apps, events, { ...opts, noReplyDays: 30 }).entries[0]!.outcome).toBe("waiting");
  });

  it("says when it cannot know where a closed application stopped (closed before history began)", () => {
    const apps = [app("old", { stage: "closed", closedReason: "lost" })];
    const events = [ev("old", null, "applied", "2026-09-01", { backfilled: true }), ev("old", null, "closed", "2026-10-01", { backfilled: true, closedReason: "lost" })];
    const f = pipelineFlow(apps, events, opts);
    expect(f.entries[0]).toMatchObject({ level: 0, outcome: "rejected", stopUnknown: true });
    expect(f.unknownStops).toBe(1);
  });

  it("keeps only applications started on or after `since`", () => {
    const apps = [app("in", { appliedAt: "2026-11-01" }), app("out", { appliedAt: "2026-08-01" })];
    expect(pipelineFlow(apps, [], { ...opts, since: "2026-10-01" }).entries.map((e) => e.id)).toEqual(["in"]);
  });

  it("counts an application pushed straight past applied, with no applied date", () => {
    const f = pipelineFlow([app("x", { stage: "screening", appliedAt: null })], [ev("x", null, "screening", "2026-09-02")], opts);
    expect(f.entries).toEqual([expect.objectContaining({ id: "x", level: 1, start: "2026-09-02" })]);
  });

  it("measures median days to first reply, first interview and offer from recorded moves only", () => {
    const apps = [
      app("a", { stage: "interview", appliedAt: "2026-09-01" }),
      app("b", { stage: "closed", closedReason: "lost", appliedAt: "2026-09-01" }),
      app("c", { stage: "offer", appliedAt: "2026-09-01" }),
      app("d", { stage: "closed", closedReason: "lost", appliedAt: "2026-09-01" }),
    ];
    const events = [
      ev("a", "applied", "screening", "2026-09-05"), ev("a", "screening", "interview", "2026-09-21"),
      ev("b", "applied", "closed", "2026-09-11", { closedReason: "lost" }),
      ev("c", "applied", "interview", "2026-09-15"), ev("c", "interview", "offer", "2026-10-11"),
      ev("d", null, "closed", "2026-09-02", { backfilled: true, closedReason: "lost" }),
    ];
    expect(pipelineFlow(apps, events, opts).timing).toEqual({ firstReply: 10, firstInterview: 17, offer: 40 });
    expect(pipelineFlow([app("z")], [], opts).timing).toEqual({ firstReply: null, firstInterview: null, offer: null });
  });

  it("compares how you applied by how far it got", () => {
    const apps = [
      app("r", { referralContactId: "c1", stage: "screening" }),
      app("b", { applyUrl: "https://www.linkedin.com/jobs/view/1" }),
      app("k", { applyUrl: "https://boards.greenhouse.io/acme/jobs/1", stage: "interview" }),
    ];
    const events = [ev("r", "applied", "screening", "2026-09-03"), ev("k", "applied", "interview", "2026-09-03")];
    expect(pipelineFlow(apps, events, opts).channels).toEqual([
      { channel: "referral", applied: 1, shortlisted: 1, interviewed: 0 },
      { channel: "careers", applied: 1, shortlisted: 1, interviewed: 1 },
      { channel: "board", applied: 1, shortlisted: 0, interviewed: 0 },
    ]);
  });
});

describe("channelOf", () => {
  it("is referral first, then a job board by host, then the company's own page", () => {
    expect(channelOf(app("x", { referralContactId: "c", applyUrl: "https://linkedin.com/x" }), BOARDS)).toBe("referral");
    expect(channelOf(app("x", { applyUrl: "https://sg.jobstreet.com/job/1" }), BOARDS)).toBe("board");
    expect(channelOf(app("x", { applyUrl: "https://notlinkedin.com/x" }), BOARDS)).toBe("careers");
    expect(channelOf(app("x", { applyUrl: "not a url" }), BOARDS)).toBe("unknown");
    expect(channelOf(app("x"), BOARDS)).toBe("unknown");
  });
});

describe("weeklyApplied", () => {
  it("counts starts per Monday week, from the first week to this one, empty weeks included", () => {
    expect(weeklyApplied(["2026-11-17", "2026-11-18", "2026-11-30"], "2026-12-01")).toEqual([
      { week: "2026-11-16", count: 2 },
      { week: "2026-11-23", count: 0 },
      { week: "2026-11-30", count: 1 },
    ]);
  });

  it("starts at `since` when given, and keeps the last `maxWeeks`", () => {
    expect(weeklyApplied([], "2026-12-01", { since: "2026-11-20" }).map((w) => w.week)).toEqual(["2026-11-16", "2026-11-23", "2026-11-30"]);
    expect(weeklyApplied(["2026-01-05"], "2026-12-01", { maxWeeks: 2 }).map((w) => w.week)).toEqual(["2026-11-23", "2026-11-30"]);
    expect(weeklyApplied([], "2026-12-01")).toEqual([]);
  });
});
