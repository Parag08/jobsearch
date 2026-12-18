import { describe, it, expect } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { editCoverLetter } from "../services/cover-letter";
import { letterBankFor } from "../cover-letter/bank";
import type { JdExtract } from "../types";
import { handleMessage } from "./server";
import type { ToolContext } from "./tools";

/** The Applying tools: build the CV, write the letter, keep the bank and the targets. */

const NOW = "2026-12-03T02:00:00.000Z";
const ctxFor = (db: FakeDb, userId = "user-1", extra: Partial<ToolContext> = {}): ToolContext => ({ db, userId, nowIso: NOW, scope: "write", ...extra });

async function call(ctx: ToolContext, name: string, args: unknown = {}) {
  const res = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, ctx);
  const result = res!.result as { content: { text: string }[]; isError: boolean };
  return { isError: result.isError, text: result.content[0].text, data: result.isError ? null : JSON.parse(result.content[0].text) };
}

const jd: JdExtract = {
  company: "Cognition",
  role: "Deployed Engineer",
  roleFamily: "product",
  sectorPath: ["IT", "AI"],
  skills: ["sql", "kubernetes"],
  keywords: ["cross-functional"],
  seniority: null,
  visaNote: null,
  location: null,
};

function seed(db: FakeDb, userId = "user-1", over: Record<string, unknown> = {}) {
  db.seed("profiles", [{ user_id: userId, display_name: "Sam Tan", target_geos: ["Singapore"], role_families: ["product"], target_titles: ["product manager"], excluded_titles: [] }]);
  db.seed("projects", [{ id: "p1", user_id: userId, name: "Files migration", org: "Nutanix", dates: "2021-2023", role: "PM", narrative: "", outcomes: [], skills: [], sector_tags: [] }]);
  db.seed("bullets", [
    { id: "b1", user_id: userId, project_id: "p1", role_family: "product", text: "Aligned 4 teams cross-functional on a 30% faster migration using SQL metrics", skills: ["sql"], variants: [], strength: 4 },
    { id: "b2", user_id: userId, project_id: "p1", role_family: "product", text: "Shipped a pricing page", skills: ["pricing"], variants: [], strength: 3 },
  ]);
  db.seed("master_cvs", [{ id: "m1", user_id: userId, role_family: "product", bullet_ids: ["b2"], summary_line: "PM", version: 1 }]);
  db.seed("applications", [
    { id: "app-1", user_id: userId, company: "Cognition", role: "Deployed Engineer", sector_id: null, stage: "saved", closed_reason: null, jd_extract: jd, jd_raw: "posting", cv_id: null, referral_contact_id: null, next_action: null, saved_at: "2026-11-18", applied_at: null, updated_at: NOW, external_ref: "cognition-de", ...over },
  ]);
}

const BODY = ["I am applying for the Deployed Engineer role at Cognition.", "At Nutanix I aligned teams on a faster migration.", "I would welcome a conversation."].join("\n\n");

describe("MCP applying tools", () => {
  it("builds the CV from the bank by rules and reads it back with the gaps", async () => {
    const db = new FakeDb();
    seed(db);
    expect((await call(ctxFor(db), "get_application_cv", { id: "app-1" })).data.cv).toBeNull();

    const built = await call(ctxFor(db), "tailor_cv", { externalRef: "cognition-de" });
    expect(built.isError).toBe(false);
    expect(built.data.cv.lines.map((l: { bulletId: string }) => l.bulletId)).toContain("b1");
    expect(built.data.cv.lines.find((l: { bulletId: string }) => l.bulletId === "b1")).toMatchObject({ org: "Nutanix", text: expect.stringContaining("30%") });
    expect(built.data.gaps).toContain("kubernetes");
    expect(built.data.cv.download).toBe("/api/export/app-1?format=pdf");

    const read = await call(ctxFor(db), "get_application_cv", { id: "app-1" });
    expect(read.data.cv.lines).toEqual(built.data.cv.lines);
  });

  it("refuses to rebuild a sent CV, or another user's", async () => {
    const db = new FakeDb();
    seed(db, "user-1", { applied_at: "2026-11-20", stage: "applied" });
    expect((await call(ctxFor(db), "tailor_cv", { id: "app-1" })).text).toMatch(/frozen/);
    expect((await call(ctxFor(db, "user-2"), "tailor_cv", { id: "app-1" })).isError).toBe(true);
    expect((await call(ctxFor(db, "user-2"), "get_application_cv", { id: "app-1" })).isError).toBe(true);
  });

  it("hands out the letter brief only with a firm detail, then stores and checks the body", async () => {
    const db = new FakeDb();
    seed(db);
    const ctx = ctxFor(db);
    expect((await call(ctx, "get_cover_letter", { id: "app-1" })).data).toMatchObject({ letter: null, brief: null });
    const briefed = await call(ctx, "get_cover_letter", { id: "app-1", firmDetail: "Cognition opened a Singapore office" });
    expect(briefed.data.brief).toContain("Cognition opened a Singapore office");

    const saved = await call(ctx, "save_cover_letter", { id: "app-1", body: `${BODY} I don't have 97 reasons.`, firmDetail: "Cognition opened a Singapore office" });
    expect(saved.data.saved).toBe(true);
    expect(saved.data.issues.length).toBeGreaterThan(0);

    const read = await call(ctx, "get_cover_letter", { id: "app-1" });
    expect(read.data.letter).toMatchObject({ writtenBy: "agent", firmDetail: "Cognition opened a Singapore office" });
    expect(read.data.letter.text).toContain("Sam Tan");
    expect((await call(ctxFor(db, "user-2"), "get_cover_letter", { id: "app-1" })).isError).toBe(true);
  });

  it("keeps a letter the user edited unless forced with their confirmation", async () => {
    const db = new FakeDb();
    seed(db);
    const ctx = ctxFor(db);
    const args = { id: "app-1", body: BODY, firmDetail: "Cognition opened a Singapore office" };
    await call(ctx, "save_cover_letter", args);
    await editCoverLetter({ db, bank: await letterBankFor({ db, userId: "user-1" }) }, "user-1", "app-1", BODY);

    expect((await call(ctx, "save_cover_letter", args)).data).toMatchObject({ saved: false, kept: "user" });
    expect((await call(ctx, "save_cover_letter", { ...args, force: true })).data.saved).toBe(false);
    expect((await call(ctx, "save_cover_letter", { ...args, force: true, confirmedByUser: true })).data.saved).toBe(true);
  });

  it("adds, changes and removes a bank point only with the user's confirmation", async () => {
    const db = new FakeDb();
    seed(db);
    const ctx = ctxFor(db);
    expect((await call(ctx, "add_cv_point", { projectId: "p1", text: "Ran a pilot" })).isError).toBe(true);
    expect((await call(ctx, "add_cv_point", { projectId: "nope", text: "Ran a pilot", confirmedByUser: true })).text).toMatch(/No project/);

    const added = await call(ctx, "add_cv_point", { projectId: "p1", text: "Ran a pilot with 3 customers", skills: ["Customer Discovery"], strength: 5, confirmedByUser: true });
    expect(added.data.point).toMatchObject({ projectId: "p1", text: "Ran a pilot with 3 customers", strength: 5 });
    const id = added.data.point.id;

    const changed = await call(ctx, "update_cv_point", { bulletId: id, text: "Ran a pilot with 4 customers", confirmedByUser: true });
    expect(changed.data.point).toMatchObject({ text: "Ran a pilot with 4 customers", strength: 5, skills: added.data.point.skills });

    expect((await call(ctxFor(db, "user-2"), "update_cv_point", { bulletId: id, text: "x", confirmedByUser: true })).text).toMatch(/No CV point/);
    expect((await call(ctxFor(db, "user-2"), "remove_cv_point", { bulletId: id, confirmedByUser: true })).isError).toBe(true);
    expect((await call(ctx, "remove_cv_point", { bulletId: id, confirmedByUser: true })).data.removed).toBe(id);
    expect(db.rows("bullets")).toHaveLength(2);
  });

  it("reads and replaces the job targets, leaving the lists not given", async () => {
    const db = new FakeDb();
    seed(db);
    const ctx = ctxFor(db);
    expect((await call(ctx, "get_job_targets")).data).toEqual({ geos: ["Singapore"], titles: ["product manager"], excludedTitles: [] });
    const set = await call(ctx, "set_job_targets", { titles: [" Product Manager ", "Product Manager ", "Chief of Staff"], excludedTitles: ["intern"] });
    expect(set.data).toEqual({ geos: ["Singapore"], titles: ["Product Manager", "Chief of Staff"], excludedTitles: ["intern"] });
    expect((await call(ctx, "set_job_targets", {})).isError).toBe(true);
    expect(db.rows("profiles")[0]!.display_name).toBe("Sam Tan");
  });

  it("gives a read-only key the reads and none of the writes", async () => {
    const res = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctxFor(new FakeDb(), "user-1", { scope: "read" }));
    const names = (res!.result as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["get_application_cv", "get_cover_letter", "get_job_targets"]));
    for (const w of ["tailor_cv", "save_cover_letter", "add_cv_point", "update_cv_point", "remove_cv_point", "set_job_targets"]) expect(names).not.toContain(w);
  });
});
