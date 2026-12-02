import { describe, expect, it } from "vitest";
import { launchHref, readLastPractice, interviewPreferences } from "./launch";

describe("direct interview entry", () => {
  const contexts = { applications: ["app-one", "app-two"], questions: ["leadership", "role:q1", "custom:q2"] };
  it("defaults to general practice and drops deleted or closed contexts", () => {
    for (const value of [null, "broken", "{}", JSON.stringify({ kind: "full", applicationId: "deleted" }), JSON.stringify({ kind: "question", questionId: "deleted", applicationId: null })]) {
      expect(readLastPractice(value, contexts)).toEqual({ kind: "full", applicationId: null });
    }
  });
  it("keeps exact roles and question IDs without resuming a different session type", () => {
    const last = { kind: "question" as const, questionId: "role:q1", applicationId: "app-two" };
    expect(readLastPractice(JSON.stringify(last), contexts)).toEqual(last);
    const quick = new URL(launchHref(last, "resume", "quick-id"), "https://example.test");
    expect(Object.fromEntries(quick.searchParams)).toEqual({ q: "role:q1", application: "app-two", mock: "1", launch: "resume", session: "quick-id" });
    const fresh = new URL(launchHref({ kind: "full", applicationId: "app-one" }, "start"), "https://example.test");
    expect(fresh.searchParams.get("full")).toBe("1");
    expect(fresh.searchParams.get("session")).toBeNull();
    expect(fresh.searchParams.get("application")).toBe("app-one");
  });
  it("uses quiet typed defaults, validates preferences and retains supported old settings", () => {
    expect(interviewPreferences(null)).toMatchObject({ input: "type", tone: "neutral", voice: false });
    expect(interviewPreferences({ input: "voice", tone: "friendly", voice: true, handsFree: false, lang: "en-GB", maxFollowUps: 2 })).toMatchObject({ input: "voice", tone: "friendly", voice: true, handsFree: false, lang: "en-GB", maxFollowUps: 2 });
    expect(interviewPreferences({ input: "oops", tone: "evil", voice: "true", maxFollowUps: 100 })).toEqual(interviewPreferences(null));
  });
});
