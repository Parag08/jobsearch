import { describe, expect, it } from "vitest";
import { launchHref, readLastPractice, interviewPreferences, canLaunchPractice, companyPracticeApplication } from "./launch";

describe("direct interview entry", () => {
  const contexts = { applications: ["app-one", "app-two"], questions: ["leadership", "role:q1", "custom:q2"] };
  it("allows quick practice without full interviews and rejects unavailable targets", () => {
    const available = { ...contexts, full: false };
    expect(canLaunchPractice({ kind: "question", questionId: "leadership", applicationId: null }, available)).toBe(true);
    expect(canLaunchPractice({ kind: "question", questionId: "role:q1", applicationId: "app-two" }, available)).toBe(true);
    expect(canLaunchPractice({ kind: "full", applicationId: null }, available)).toBe(false);
    expect(canLaunchPractice({ kind: "question", questionId: "deleted", applicationId: null }, available)).toBe(false);
    expect(canLaunchPractice({ kind: "question", questionId: "role:q1", applicationId: "closed" }, available)).toBe(false);
    expect(canLaunchPractice({ kind: "full", applicationId: "app-two" }, { ...available, full: true })).toBe(true);
  });
  it("resolves shared company practice only for an explicit role or a unique application", () => {
    const applications = [{ id: "one", company: "Orchard Commerce" }, { id: "two", company: "Orchard Commerce" }, { id: "other", company: "Kestrel AI" }];
    expect(companyPracticeApplication("Orchard Commerce", applications)).toBeNull();
    expect(companyPracticeApplication("Orchard Commerce", applications, "two")).toBe("two");
    expect(companyPracticeApplication("Orchard Commerce", applications, "other")).toBeNull();
    expect(companyPracticeApplication("Kestrel AI", applications)).toBe("other");
    expect(companyPracticeApplication("Removed company", applications)).toBeNull();
  });
  it("does not start fresh with an ambiguous legacy company context or another role's question", () => {
    const available = { full: true, applications: ["one", "two"], questions: ["company:q", "role:q"], questionApplications: { "company:q": ["one", "two"], "role:q": ["one"] } };
    expect(canLaunchPractice({ kind: "question", questionId: "company:q", applicationId: null }, available)).toBe(false);
    expect(canLaunchPractice({ kind: "question", questionId: "company:q", applicationId: "two" }, available)).toBe(true);
    expect(canLaunchPractice({ kind: "question", questionId: "role:q", applicationId: "two" }, available)).toBe(false);
  });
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
