import { describe, expect, it } from "vitest";
import { questionPracticeHref } from "./question-link";

describe("questionPracticeHref", () => {
  const role = { prep: "company", application: "application-1" };
  it("opens a job-plan bank topic in the general bank instead of selecting another company question", () => {
    const url = new URL(questionPracticeHref(role, "team-led-team"), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ prep: "general", tab: "behavioural", q: "team-led-team" });
  });
  it.each(["role:stable-question", "company:company:why"])("retains the chosen application for %s", (id) => {
    const url = new URL(questionPracticeHref(role, id), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ ...role, q: id });
  });
});
