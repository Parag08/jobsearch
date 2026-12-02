import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { createFullSession, getFullSession } from "../repos/full-sessions";
import { closeFull, startFull } from "../interview/full-session";
import { cannedText } from "../demo/canned";

const write = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("redirect"); } }));
vi.mock("@/lib/services/ai-write", () => ({ aiReady: () => true, aiWrite: (...args: unknown[]) => write(...args) }));
let db = new FakeDb();
vi.mock("@/lib/db", () => ({ getWorkspace: async () => ({ db, userId: "u1", cannedAi: true }) }));
const { finishFullAction, fullDebriefAction, resumeFullAction } = await import("../../app/app/interview/full-actions");
const answer = "I led an onboarding pilot after interviewing customers about the hand-offs. I chose a shared queue with support and tracked how quickly customers received help through the new process.";
const prefix = { speakingSeconds: 10, words: 20, wordsPerMinute: 120, pauses: 1, longestPauseSeconds: 1, medianPitchHz: 150, pitchVariation: 2 };
const complete = { ...prefix, speakingSeconds: 30, words: 60, pauses: 4 };

beforeEach(() => { db = new FakeDb(); write.mockReset(); });

describe("full report retry", () => {
  it("resumes only an owned full session in the requested application context", async () => {
    const session = startFull({ applicationId: "role-one", company: "Fictional company", role: "Role one", source: "job", round: null, interviewer: null, contextLabel: "Job", topics: [{ id: "t1", kind: "opener", competency: "c", text: "Q?", short: "Q", lookFor: "l", context: null }] }, { maxTopics: 2, topicFollowUps: 1, totalFollowUps: 1 }, "neutral", "2026-11-20T10:00:00Z");
    const stored = await createFullSession(db, "u1", session);
    expect((await resumeFullAction(stored.id, "role-one")).session).toEqual(session);
    expect((await resumeFullAction(stored.id, "role-two")).error).toContain("different practice context");
    expect((await resumeFullAction(stored.id, null)).error).toContain("different practice context");
    const other = await createFullSession(db, "u2", session);
    expect((await resumeFullAction(other.id, "role-one")).error).toContain("could not be found");
  });
  it.each([false, true])("keeps complete delivery after scoring fails (already closed: %s)", async (alreadyClosed) => {
    const session = startFull({ applicationId: null, company: "", role: "", source: "general", round: null, interviewer: null, contextLabel: "Practice", topics: [{ id: "t1", kind: "opener", competency: "c", text: "Q?", short: "Q", lookFor: "l", context: null }] }, { maxTopics: 2, topicFollowUps: 1, totalFollowUps: 1 }, "neutral", "2026-11-20T10:00:00Z");
    const stored = await createFullSession(db, "u1", alreadyClosed ? closeFull(session, answer, "2026-11-20T10:00:30Z") : session);
    write.mockRejectedValueOnce(new Error("Temporary scoring failure"));
    const failed = await finishFullAction({ sessionId: stored.id, answer: alreadyClosed ? undefined : answer, voice: complete, durationSeconds: 31 });
    expect(failed.error).toContain("Temporary scoring failure");
    expect((await getFullSession(db, "u1", stored.id))?.reportDetails?.voice).toEqual(complete);
    write.mockResolvedValueOnce(cannedText("full-debrief", { topicIds: ["t1"], firstAnswer: answer }));
    const retried = await finishFullAction({ sessionId: stored.id, voice: prefix, durationSeconds: 2 });
    expect(retried.error).toBeUndefined();
    expect(retried.voice).toEqual(complete);
    expect(retried.durationSeconds).toBe(31);
    expect((await fullDebriefAction(stored.id)).voice).toEqual(complete);
  });
});
