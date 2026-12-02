import { describe, expect, it } from "vitest";
import { FakeDb } from "./fake-db";
import { createMockSession, deleteMockSession, getMockSession, listMockSessionSummaries, saveMockSession } from "./mock-sessions";
import { startMock, closeMock } from "../interview/mock";

const T0 = "2026-11-27T00:00:00.000Z";
const session = () => startMock({ id: "q1", text: "Tell me about a time." }, { tone: "neutral", maxFollowUps: 2 }, T0);

describe("mock sessions", () => {
  it("keeps finished unscored transcripts when clearing stale running interviews", async () => {
    const db = new FakeDb();
    const closed = closeMock(session(), "I only began.", T0);
    const id = await createMockSession(db, "u1", closed, T0);
    await createMockSession(db, "u1", session(), "2026-11-28T01:00:00.000Z");
    expect(await getMockSession(db, "u1", id)).toEqual(closed);
  });

  it("are kept per user and saved each turn", async () => {
    const db = new FakeDb();
    const id = await createMockSession(db, "u1", session(), T0);
    expect(await getMockSession(db, "u2", id)).toBeNull();
    const closed = closeMock(session(), "I led it.", T0);
    await saveMockSession(db, "u1", id, closed, T0);
    expect(await getMockSession(db, "u1", id)).toMatchObject({ status: "done" });
    await deleteMockSession(db, "u1", id);
    expect(await getMockSession(db, "u1", id)).toBeNull();
  });

  it("starting fresh preserves older unfinished interviews until explicitly discarded", async () => {
    const db = new FakeDb();
    const old = await createMockSession(db, "u1", session(), T0);
    const other = await createMockSession(db, "u2", session(), T0);
    await createMockSession(db, "u1", session(), "2026-11-28T01:00:00.000Z");
    expect(await getMockSession(db, "u1", old)).not.toBeNull();
    expect(await getMockSession(db, "u2", other)).not.toBeNull();
  });

  it("lists resumable question contexts newest first without leaking other users or transcripts", async () => {
    const db = new FakeDb();
    const old = await createMockSession(db, "u1", session(), T0);
    const scoped = { ...session(), applicationId: "app-two" };
    const recent = await createMockSession(db, "u1", scoped, "2026-11-29T00:00:00.000Z");
    await createMockSession(db, "u2", session(), "2026-11-30T00:00:00.000Z");
    // A page of newer finished mocks must not hide older paused interviews.
    for (let i = 0; i < 101; i++) await createMockSession(db, "u1", closeMock(session(), "A short answer.", T0), "2026-12-01T00:00:00.000Z");
    expect(await listMockSessionSummaries(db, "u1")).toEqual([
      { id: recent, questionId: "q1", applicationId: "app-two", status: "running", updatedAt: "2026-11-29T00:00:00.000Z" },
      { id: old, questionId: "q1", applicationId: null, status: "running", updatedAt: T0 },
    ]);
  });
});
