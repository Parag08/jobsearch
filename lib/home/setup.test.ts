import { describe, it, expect } from "vitest";
import { setupChecklist } from "./setup";

const empty = { roles: 0, points: 0, targetTitles: 0, assistantKeys: 0, assistantUsed: false, applications: 0, contacts: 0 };

describe("setupChecklist", () => {
  it("lists every step for a new workspace, none done, each with a page", () => {
    const c = setupChecklist(empty);
    expect(c.done).toBe(0);
    expect(c.steps.map((s) => s.key)).toEqual(["experience", "points", "targets", "assistant", "application", "contact"]);
    expect(c.steps.every((s) => s.href.startsWith("/app"))).toBe(true);
    expect(c.complete).toBe(false);
  });

  it("marks steps done from the workspace's own counts", () => {
    const c = setupChecklist({ ...empty, roles: 2, points: 4, assistantKeys: 1 });
    const done = Object.fromEntries(c.steps.map((s) => [s.key, s.done]));
    expect(done).toMatchObject({ experience: true, points: false, assistant: false });
    expect(c.steps.find((s) => s.key === "points")!.text).toContain("4 of 9");
    expect(c.steps.find((s) => s.key === "assistant")!.text).toMatch(/has not connected/);
  });

  it("is complete when everything is in place", () => {
    const c = setupChecklist({ roles: 3, points: 9, targetTitles: 1, assistantKeys: 1, assistantUsed: true, applications: 1, contacts: 1 });
    expect(c.complete).toBe(true);
    expect(c.done).toBe(c.steps.length);
  });
});
