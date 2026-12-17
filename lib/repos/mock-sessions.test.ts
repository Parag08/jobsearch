import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";
import { createMockSession, deleteMockSession, getMockSession, listMockSessionSummaries, saveMockSession } from "./mock-sessions";
import { applyFollowUp, closeMock, startMock, type MockSession } from "../interview/mock";

const T0 = "2026-11-27T00:00:00.000Z";
const session = () => startMock({ id: "q1", text: "Tell me about a time." }, { tone: "neutral", maxFollowUps: 2 }, T0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

async function createAt(db: FakeDb, userId: string, s: MockSession, iso: string): Promise<string> {
  vi.setSystemTime(iso);
  return createMockSession(db, userId, s);
}

describe("mock sessions", () => {
  it("keeps finished unscored transcripts when clearing stale running interviews", async () => {
    const db = new FakeDb();
    const closed = closeMock(session(), "I only began.", T0);
    const id = await createMockSession(db, "u1", session());
    await saveMockSession(db, "u1", id, closed);
    await createAt(db, "u1", session(), "2026-11-28T01:00:00.000Z");
    expect(await getMockSession(db, "u1", id)).toEqual(closed);
  });

  it("are kept per user and saved each turn", async () => {
    const db = new FakeDb();
    const id = await createMockSession(db, "u1", session());
    expect(await getMockSession(db, "u2", id)).toBeNull();
    const closed = closeMock(session(), "I led it.", T0);
    await saveMockSession(db, "u1", id, closed);
    expect(await getMockSession(db, "u1", id)).toMatchObject({ status: "done" });
    await deleteMockSession(db, "u1", id);
    expect(await getMockSession(db, "u1", id)).toBeNull();
  });

  it("starting fresh preserves older unfinished interviews until explicitly discarded", async () => {
    const db = new FakeDb();
    const old = await createMockSession(db, "u1", session());
    const other = await createMockSession(db, "u2", session());
    await createAt(db, "u1", session(), "2026-11-28T01:00:00.000Z");
    expect(await getMockSession(db, "u1", old)).not.toBeNull();
    expect(await getMockSession(db, "u2", other)).not.toBeNull();
  });

  it("lists resumable question contexts newest first without leaking other users or transcripts", async () => {
    const db = new FakeDb();
    const old = await createAt(db, "u1", session(), T0);
    const scoped = { ...session(), applicationId: "app-two" };
    const recent = await createAt(db, "u1", scoped, "2026-11-29T00:00:00.000Z");
    await createAt(db, "u2", session(), "2026-11-30T00:00:00.000Z");
    // A page of newer finished mocks must not hide older paused interviews.
    vi.setSystemTime("2026-12-01T00:00:00.000Z");
    for (let i = 0; i < 101; i++) {
      const id = await createMockSession(db, "u1", session());
      await saveMockSession(db, "u1", id, closeMock(session(), "A short answer.", T0));
    }
    expect(await listMockSessionSummaries(db, "u1")).toEqual([
      { id: recent, questionId: "q1", applicationId: "app-two", status: "running", updatedAt: "2026-11-29T00:00:00.000Z" },
      { id: old, questionId: "q1", applicationId: null, status: "running", updatedAt: T0 },
    ]);
  });

  // Migration 0033: owners cannot write the table; create_mock_session and save_mock_session only
  // open a fresh interview and append to a running one.
  it("opens only a fresh interview: one question, running, no follow-ups yet", async () => {
    const db = new FakeDb();
    const advanced = applyFollowUp(session(), "I led it.", { probe: "result", say: "What changed?" }, T0);
    for (const bad of [closeMock(session(), "I led it.", T0), advanced, { ...session(), durationSeconds: 60 }, { ...session(), extra: "x" }]) {
      await expect(createMockSession(db, "u1", bad as MockSession)).rejects.toThrow();
    }
    expect(db.rows("interview_mock_sessions")).toHaveLength(0);
  });

  it("only appends to the owner's running interview, never rewrites or reopens it", async () => {
    const db = new FakeDb();
    const start = session();
    const id = await createMockSession(db, "u1", start);
    const turn = applyFollowUp(start, "I led it.", { probe: "result", say: "What changed?" }, T0);
    const rewritten = { ...turn, turns: [{ ...turn.turns[0], text: "An easier question." }, ...turn.turns.slice(1)] };
    const refused: MockSession[] = [
      rewritten,
      { ...turn, maxFollowUps: 4 },
      { ...turn, tone: "friendly" },
      { ...turn, questionId: "q2" },
      { ...turn, applicationId: "app" },
      { ...turn, turns: [...turn.turns, ...turn.turns.slice(1)] },
    ];
    for (const bad of refused) await expect(saveMockSession(db, "u1", id, bad)).rejects.toThrow();
    await expect(saveMockSession(db, "u2", id, turn)).rejects.toThrow();

    await saveMockSession(db, "u1", id, turn);
    const second = applyFollowUp(turn, "About 30%.", { probe: "numbers", say: "How many?" }, T0);
    await saveMockSession(db, "u1", id, second);
    const pastLimit = applyFollowUp(second, "Because it mattered.", { probe: "depth", say: "Why?" }, T0);
    await expect(saveMockSession(db, "u1", id, pastLimit)).rejects.toThrow();
    const timed = { ...second, durationSeconds: 90 };
    await saveMockSession(db, "u1", id, timed);
    await expect(saveMockSession(db, "u1", id, { ...second, durationSeconds: 10 })).rejects.toThrow();
    const closed = closeMock(timed, "It shipped.", T0);
    await saveMockSession(db, "u1", id, closed);
    await expect(saveMockSession(db, "u1", id, { ...closed, status: "running" })).rejects.toThrow();
    expect(await getMockSession(db, "u1", id)).toEqual(closed);
  });
});
