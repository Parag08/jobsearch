import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { listTokenLedger } from "../repos/token-ledger";
import { upsertApplication } from "./agent-sync";

// The quick mock interview through its real server actions: the session stays on the server, and
// past the per-user AI call limit no turn reaches the provider.
const stream = vi.fn();
vi.mock("@/lib/adapters/vercel-gateway-stream", () => ({ streamGatewayText: (...a: unknown[]) => stream(...a) }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("redirect"); } }));
let db = new FakeDb();
vi.mock("@/lib/db", () => ({ getWorkspace: async () => ({ db, userId: "u1", mode: "live", email: null, files: null, cannedAi: false }) }));

const { discardMockAction, startMockAction, mockTurnAction, resumeMockAction, endMockAction, mockFeedbackAction } = await import("../../app/app/actions");
const QUESTION = "custom:q1";

beforeEach(() => {
  db = new FakeDb();
  db.seed("interview_custom_questions", [{ id: "q1", user_id: "u1", text: "Tell me about a conflict you resolved.", created_at: "2026-11-27T00:00:00.000Z" }]);
  stream.mockReset();
  stream.mockImplementation(async function* () {
    yield JSON.stringify({ probe: "result", say: "What was the result?" });
  });
  vi.stubEnv("AI_GATEWAY_API_KEY", "k");
  vi.stubEnv("AI_CALL_LIMIT", "2");
});

describe("mockTurnAction", () => {
  it("keeps a changed draft unsaved rather than silently dropping it during stale end", async () => {
    const started = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    await mockTurnAction({ sessionId: started.sessionId!, answer: "We sorted it out.", turns: started.session!.turns.length });
    const edited = "I corrected my answer after the connection failed.";
    const ended = await endMockAction({ sessionId: started.sessionId!, answer: edited, turns: started.session!.turns.length });
    expect(ended.error).toContain("edited draft");
    const saved = await resumeMockAction({ sessionId: started.sessionId!, questionId: QUESTION });
    expect(saved.session?.status).toBe("running");
    expect(saved.session?.turns.filter((t) => t.role === "candidate").map((t) => t.text)).toEqual(["We sorted it out."]);
  });

  it("refuses an answer longer than a stored turn, whole, so the draft can be shortened and nothing is cut", async () => {
    const started = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    const long = `${"I led the rollout myself. ".repeat(239)}🙂`;
    const turns = started.session!.turns.length;
    for (const r of [
      await mockTurnAction({ sessionId: started.sessionId!, answer: long, turns }),
      await endMockAction({ sessionId: started.sessionId!, answer: long, turns }),
      await mockFeedbackAction({ sessionId: started.sessionId!, answer: long }),
    ]) {
      expect(r.error).toContain("over 6000 characters");
    }
    const saved = await resumeMockAction({ sessionId: started.sessionId!, questionId: QUESTION });
    expect(saved.session).toEqual(started.session);
    expect(stream).not.toHaveBeenCalled();
  });

  it("starts and retains the explicitly chosen role for a shared company question", async () => {
    const older = await upsertApplication({ db }, "u1", { company: "Acme", role: "Earlier role" }, "2026-11-01");
    await upsertApplication({ db }, "u1", { company: "Acme", role: "Latest role" }, "2026-11-02");
    const started = await startMockAction({ questionId: "company:acme:role", applicationId: older.record.id, tone: "neutral", maxFollowUps: 4 });
    expect(started.session?.turns[0].text).toContain("Earlier role");
    expect(started.session?.turns[0].text).not.toContain("Latest role");
    const resumed = await resumeMockAction({ sessionId: started.sessionId!, questionId: "company:acme:role" });
    expect(resumed.session?.applicationId).toBe(older.record.id);
    expect((await startMockAction({ questionId: "company:acme:role", applicationId: "not-owned", tone: "neutral", maxFollowUps: 4 })).error).toBe("Unknown question.");
  });

  it("does not append a lost-response draft again when ending an advanced short mock", async () => {
    const started = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    const answer = "We sorted it out.";
    await mockTurnAction({ sessionId: started.sessionId!, answer, turns: started.session!.turns.length });
    const ended = await endMockAction({ sessionId: started.sessionId!, answer, turns: started.session!.turns.length });
    expect(ended.session?.status).toBe("done");
    expect(ended.session?.turns.filter((t) => t.role === "candidate").map((t) => t.text)).toEqual([answer]);
  });

  it("persists an early ending and pending short answer without scoring or a provider call", async () => {
    const started = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    const ended = await endMockAction({ sessionId: started.sessionId!, answer: "A short unfinished answer.", durationSeconds: 27.8 });
    expect(ended.session).toHaveProperty("durationSeconds", 27);
    expect(ended.session?.status).toBe("done");
    expect(ended.session?.turns.filter((t) => t.role === "candidate").map((t) => t.text)).toEqual(["A short unfinished answer."]);
    expect((await resumeMockAction({ sessionId: started.sessionId!, questionId: QUESTION })).session).toEqual(ended.session);
    expect((await endMockAction({ sessionId: started.sessionId!, answer: "A short unfinished answer." })).session).toEqual(ended.session);
    expect(await mockTurnAction({ sessionId: started.sessionId!, answer: "More." })).toMatchObject({ error: "This interview has finished." });
    expect(stream).not.toHaveBeenCalled();
  });

  it("resumes only the owned session for the selected stable question id", async () => {
    const started = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    expect(await resumeMockAction({ sessionId: started.sessionId!, questionId: QUESTION })).toMatchObject({ session: started.session });
    expect(await resumeMockAction({ sessionId: started.sessionId!, questionId: "custom:another" })).toMatchObject({ error: expect.stringMatching(/could not be found/) });
    await db.from("interview_mock_sessions").update({ user_id: "another-user" }).eq("id", started.sessionId!);
    expect(await resumeMockAction({ sessionId: started.sessionId!, questionId: QUESTION })).toMatchObject({ error: expect.stringMatching(/could not be found/) });
    expect(stream).not.toHaveBeenCalled();
  });

  it("does not apply an already-saved answer again when retrying after a lost response", async () => {
    const started = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    const input = { sessionId: started.sessionId!, answer: "We sorted it out.", turns: started.session!.turns.length };
    const first = await mockTurnAction(input);
    const retry = await mockTurnAction(input);
    expect(retry.session).toEqual(first.session);
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it("logs the gateway's prompt and output tokens for the follow-up", async () => {
    const model = "openai/interviewer";
    vi.stubEnv("AI_GATEWAY_INTERVIEWER_MODEL", model);
    stream.mockImplementationOnce(async function* ({ onUsage }) {
      yield JSON.stringify({ probe: "result", say: "What was the result?" });
      await onUsage?.({ model, tokensIn: 513, tokensOut: 27 });
    });

    const { sessionId } = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    const result = await mockTurnAction({ sessionId: sessionId!, answer: "We sorted it out." });

    expect(result.error).toBeUndefined();
    expect(await listTokenLedger(db, "u1")).toEqual([
      expect.objectContaining({ module: "interview-follow-up", model, tokensIn: 513, tokensOut: 27 }),
    ]);
  });

  it("also logs a billed completion when its reply cannot be parsed and the premium model is tried", async () => {
    vi.stubEnv("AI_GATEWAY_INTERVIEWER_MODEL", "openai/interviewer");
    vi.stubEnv("AI_GATEWAY_PREMIUM_MODEL", "mistral/premium");
    stream.mockImplementationOnce(async function* ({ model, onUsage }) {
      yield "Not JSON";
      await onUsage?.({ model, tokensIn: 513, tokensOut: 11 });
    }).mockImplementationOnce(async function* ({ model, onUsage }) {
      yield JSON.stringify({ probe: "result", say: "What was the result?" });
      await onUsage?.({ model, tokensIn: 520, tokensOut: 27 });
    });

    const { sessionId } = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    const result = await mockTurnAction({ sessionId: sessionId!, answer: "We sorted it out." });

    expect(result.error).toBeUndefined();
    expect(await listTokenLedger(db, "u1")).toEqual([
      expect.objectContaining({ module: "interview-follow-up", model: "openai/interviewer", tokensIn: 513, tokensOut: 11 }),
      expect.objectContaining({ module: "interview-follow-up", model: "mistral/premium", tokensIn: 520, tokensOut: 27 }),
    ]);
  });

  it("takes the session id, not a session the browser could replay", async () => {
    const started = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    expect(started.error).toBeUndefined();
    const forged = await mockTurnAction({ session: started.session, answer: "I did it." } as never);
    expect(forged.error).toMatch(/could not be found/);
    expect(stream).not.toHaveBeenCalled();
  });

  it("never reaches the provider past the limit, however often it is called", async () => {
    const started = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    const results = [];
    for (let i = 0; i < 4; i++) {
      // A fresh interview each time, so the follow-up cap is not what stops the calls.
      const s = i === 0 ? started : await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
      results.push(await mockTurnAction({ sessionId: s.sessionId!, answer: "We sorted it out." }));
    }
    expect(stream).toHaveBeenCalledTimes(2);
    expect(results.slice(2).every((r) => /AI limit/.test(r.error ?? ""))).toBe(true);
  });

  it("only moves a session forward: a replayed turn adds to it, it does not restart it", async () => {
    vi.stubEnv("AI_CALL_LIMIT", "100");
    const { sessionId } = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 1 });
    await mockTurnAction({ sessionId: sessionId!, answer: "We sorted it out." });
    const again = await mockTurnAction({ sessionId: sessionId!, answer: "We sorted it out." });
    expect(again.session?.status).toBe("done");
    expect(await mockTurnAction({ sessionId: sessionId!, answer: "Again." })).toMatchObject({ error: "This interview has finished." });
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it("drops the server's copy when the interview is discarded", async () => {
    const { sessionId } = await startMockAction({ questionId: QUESTION, tone: "neutral", maxFollowUps: 4 });
    await discardMockAction({ sessionId: sessionId! });
    expect(await mockTurnAction({ sessionId: sessionId!, answer: "We sorted it out." })).toMatchObject({ error: expect.stringMatching(/could not be found/) });
    expect(stream).not.toHaveBeenCalled();
  });
});
