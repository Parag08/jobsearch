import { describe, expect, it } from "vitest";
import { OUTCOME, defaultClosedBy, parseOutcome, reachedFromEvents } from "./outcome";

describe("parseOutcome", () => {
  it("keeps a valid record, trimming the notes", () => {
    expect(parseOutcome({ reachedStage: "interview", closedBy: "them", notes: "  Stumbled on pricing.  " }))
      .toEqual({ ok: true, outcome: { reachedStage: "interview", closedBy: "them", notes: "Stumbled on pricing." } });
  });
  it("allows an unknown stage and empty notes", () => {
    expect(parseOutcome({ reachedStage: "", closedBy: "nobody", notes: "" }))
      .toEqual({ ok: true, outcome: { reachedStage: null, closedBy: "nobody", notes: "" } });
  });
  it("refuses closed as the stage reached, an unknown closer, and notes that are too long", () => {
    expect(parseOutcome({ reachedStage: "closed", closedBy: "them", notes: "" }).ok).toBe(false);
    expect(parseOutcome({ reachedStage: "applied", closedBy: "robot", notes: "" }).ok).toBe(false);
    expect(parseOutcome({ reachedStage: "applied", closedBy: "me", notes: "x".repeat(OUTCOME.maxNoteChars + 1) }).ok).toBe(false);
  });
});

describe("defaultClosedBy", () => {
  it("follows the closing reason", () => {
    expect(defaultClosedBy("withdrawn")).toBe("me");
    expect(defaultClosedBy("lost")).toBe("them");
    expect(defaultClosedBy("ghosted")).toBe("nobody");
    expect(defaultClosedBy("won")).toBe("me");
  });
});

describe("reachedFromEvents", () => {
  const ev = (applicationId: string, from: "applied" | "interview" | null, at: string) =>
    ({ applicationId, from, to: "closed" as const, closedReason: "lost" as const, at, backfilled: from === null });
  it("is the stage the application was in when it last closed", () => {
    expect(reachedFromEvents([ev("a", "applied", "2026-01-01"), ev("a", "interview", "2026-02-01"), ev("b", "applied", "2026-03-01")], "a")).toBe("interview");
  });
  it("is unknown for a backfilled close or no close at all", () => {
    expect(reachedFromEvents([ev("a", null, "2026-01-01")], "a")).toBeNull();
    expect(reachedFromEvents([], "a")).toBeNull();
  });
});
