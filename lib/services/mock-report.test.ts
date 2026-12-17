import { expect, it, vi } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { createMockSession, saveMockSession } from "../repos/mock-sessions";
import { listAttempts } from "../repos/answers";
import { startMock, applyFollowUp, closeMock } from "../interview/mock";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("redirect"); } }));
const db = new FakeDb();
vi.mock("@/lib/db", () => ({ getWorkspace: async () => ({ db, userId: "u1", cannedAi: true }) }));
const { mockFeedbackAction } = await import("../../app/app/actions");

it("stores total duration without using follow-up time to judge the main answer", async () => {
  const question = { id: "custom:q1", text: "Tell me about your work." };
  db.seed("interview_custom_questions", [{ id: "q1", user_id: "u1", text: question.text, created_at: "2026-11-29T00:00:00Z" }]);
  const main = "I led an onboarding pilot after interviewing customers about the hand-offs. I chose a shared queue with support and tracked how quickly customers received help through the new process.";
  const start = startMock(question, { tone: "neutral", maxFollowUps: 1 }, "2026-11-29T00:00:00Z");
  const followed = applyFollowUp(start, main, { probe: "result", say: "What changed?" }, "2026-11-29T00:01:00Z");
  const session = closeMock(followed, "I measured the customer response time before the pilot and compared it with the next month.", "2026-11-29T00:04:00Z");
  const id = await createMockSession(db, "u1", start);
  await saveMockSession(db, "u1", id, followed);
  await saveMockSession(db, "u1", id, { ...session, durationSeconds: 240 });
  const report = await mockFeedbackAction({ sessionId: id });
  expect(report.error).toBeUndefined();
  expect(report.signals?.durationSeconds).toBeNull();
  expect(report.signals?.wordsPerMinute).toBeNull();
  expect((await listAttempts(db, "u1"))[0].durationSeconds).toBe(240);
});
