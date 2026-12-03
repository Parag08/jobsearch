import { describe, it, expect } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { listAgentActivity, logAgentActivity } from "../repos/agent-activity";
import { activityLabel, activityTarget } from "./activity";
import { handleMessage } from "./server";
import type { ToolContext } from "./tools";

const NOW = "2026-12-03T02:00:00.000Z";

function ctxFor(db: FakeDb, userId = "user-1", scope: "read" | "write" = "write"): ToolContext {
  return { db, userId, nowIso: NOW, scope, recordActivity: (e) => logAgentActivity(db, userId, { ...e, at: NOW }) };
}
const call = (ctx: ToolContext, name: string, args: unknown = {}) =>
  handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, ctx);

describe("agent activity", () => {
  it("names the record a write touched and never its content", () => {
    expect(activityTarget({ externalRef: "cognition-de", body: "Dear team" })).toBe("cognition-de");
    expect(activityTarget({ body: "Dear team", text: "secret" })).toBeNull();
    expect(activityTarget({ id: 42 })).toBeNull();
    expect(activityTarget({ id: "app-1", externalRef: "cognition-de" })).toBe("app-1");
    expect(activityTarget({ name: "Ray Tan", company: "Cognition" })).toBe("Ray Tan");
    expect(activityTarget({ companyId: "c-1", facts: [{ url: "https://x" }] })).toBe("c-1");
    expect(activityTarget({ externalRefs: ["q-1", "q-2"] })).toBe("q-1, q-2");
    expect(activityTarget({ externalRef: "story-1", bulletId: "b-1" })).toBe("story-1");
    expect(activityTarget({ role: "PM", company: "Cognition" })).toBe("PM, Cognition");
    expect(activityTarget({ company: "Cognition" })).toBe("Cognition");
    expect(activityTarget("x")).toBeNull();
    expect(activityLabel("save_cover_letter")).toBe("Save cover letter");
  });

  it("records each write, failed ones too, for that user only", async () => {
    const db = new FakeDb();
    db.seed("profiles", [{ user_id: "user-1", display_name: "Sam", target_geos: [], role_families: [], target_titles: [], excluded_titles: [] }]);
    await call(ctxFor(db), "upsert_contact", { externalRef: "li:ray", name: "Ray Tan" });
    await call(ctxFor(db), "remove_cv_point", { bulletId: "nope", confirmedByUser: true });

    const log = await listAgentActivity(db, "user-1");
    expect(log.map((e) => [e.tool, e.target, e.ok]).sort()).toEqual([
      ["remove_cv_point", "nope", false],
      ["upsert_contact", "li:ray", true],
    ]);
    expect(await listAgentActivity(db, "user-2")).toEqual([]);
  });

  it("lists newest first, in the order a batch ran", async () => {
    const db = new FakeDb();
    await logAgentActivity(db, "user-1", { tool: "first", target: null, ok: true, at: "2026-12-03T02:00:00.001Z" });
    await logAgentActivity(db, "user-1", { tool: "second", target: null, ok: true, at: "2026-12-03T02:00:00.002Z" });
    expect((await listAgentActivity(db, "user-1", 1)).map((e) => e.tool)).toEqual(["second"]);
  });

  it("does not record reads, or writes a read-only key was refused", async () => {
    const db = new FakeDb();
    await call(ctxFor(db), "list_contacts");
    await call(ctxFor(db, "user-1", "read"), "upsert_contact", { externalRef: "li:ray", name: "Ray Tan" });
    expect(await listAgentActivity(db, "user-1")).toEqual([]);
  });

  it("still answers when the log cannot be written", async () => {
    const db = new FakeDb();
    const ctx: ToolContext = { ...ctxFor(db), recordActivity: () => Promise.reject(new Error("down")) };
    const res = await call(ctx, "upsert_contact", { externalRef: "li:ray", name: "Ray Tan" });
    expect((res!.result as { isError: boolean }).isError).toBe(false);
  });
});
