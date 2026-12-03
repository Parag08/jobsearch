import { describe, it, expect } from "vitest";
import { parseStoryForm, STORY_FIELD_MAX } from "./form";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const FULL = { projectId: "p1", situation: " Launch was late ", task: "Get it out", action: "I cut scope", result: "Shipped 3 weeks early" };

describe("parseStoryForm", () => {
  it("trims the four parts and keeps the role", () => {
    expect(parseStoryForm(form(FULL))).toEqual({
      ok: true,
      value: { projectId: "p1", bulletId: null, situation: "Launch was late", task: "Get it out", action: "I cut scope", result: "Shipped 3 weeks early" },
    });
  });

  it("keeps the point it backs", () => {
    const r = parseStoryForm(form({ ...FULL, bulletId: "b1" }));
    expect(r.ok && r.value.bulletId).toBe("b1");
  });

  it("refuses a story with no action or no result", () => {
    expect(parseStoryForm(form({ ...FULL, result: "  " }))).toEqual({ ok: false, error: "Add the result: what changed because of it?" });
    expect(parseStoryForm(form({ ...FULL, action: "" }))).toEqual({ ok: false, error: "Add what you did." });
  });

  it("refuses a missing role or an over-long part", () => {
    expect(parseStoryForm(form({ ...FULL, projectId: "" })).ok).toBe(false);
    expect(parseStoryForm(form({ ...FULL, action: "x".repeat(STORY_FIELD_MAX + 1) })).ok).toBe(false);
  });
});
