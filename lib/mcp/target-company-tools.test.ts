import { describe, expect, it } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { handleMessage } from "./server";
import type { ToolContext } from "./tools";

const NOW = "2026-12-04T05:00:00.000Z";
const ctxFor = (db: FakeDb, scope: "read" | "write" = "write"): ToolContext => ({ db, userId: "u", nowIso: NOW, scope });

async function call(ctx: ToolContext, name: string, args: unknown = {}) {
  const res = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, ctx);
  const result = res!.result as { content: { text: string }[]; isError: boolean };
  return { isError: result.isError, data: result.isError ? result.content[0].text : JSON.parse(result.content[0].text) };
}

const fit = { roleFamily: "FDE", roleNeed: "posted", sponsorSignal: "strong", routeIn: "INSEAD alumni", note: "Applied AI team in Singapore" };

describe("target company tools", () => {
  it("adds a company with its hiring fit, dated today, and lists it back", async () => {
    const db = new FakeDb();
    const added = await call(ctxFor(db), "upsert_target_company", { name: "Lighthouse", website: "https://lighthouse.ai", ...fit });
    expect(added.isError).toBe(false);
    expect(added.data).toMatchObject({ created: true, company: { name: "Lighthouse", fit: { ...fit, assessedAt: "2026-12-04" }, rank: 5 } });

    const listed = await call(ctxFor(db, "read"), "list_target_companies", { roleFamily: "fde" });
    expect(listed.data.companies.map((c: { name: string }) => c.name)).toEqual(["Lighthouse"]);
  });

  it("refuses unknown fields and values outside the scales", async () => {
    const db = new FakeDb();
    expect((await call(ctxFor(db), "upsert_target_company", { name: "Lighthouse", ...fit, sponsorSignal: "yes" })).isError).toBe(true);
    expect((await call(ctxFor(db), "upsert_target_company", { name: "Lighthouse", ...fit, salary: 1 })).isError).toBe(true);
  });

  it("is marked destructive and replaces an assessment only with confirmedByUser", async () => {
    const db = new FakeDb();
    await call(ctxFor(db), "upsert_target_company", { name: "Lighthouse", ...fit });
    expect((await call(ctxFor(db), "upsert_target_company", { name: "Lighthouse", ...fit, roleNeed: "none" })).isError).toBe(true);
    const ok = await call(ctxFor(db), "upsert_target_company", { name: "Lighthouse", ...fit, roleNeed: "none", confirmedByUser: true });
    expect(ok.data.company.fit.roleNeed).toBe("none");
    const res = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctxFor(db));
    const tool = (res!.result as { tools: { name: string; annotations: { destructiveHint: boolean } }[] }).tools.find((t) => t.name === "upsert_target_company")!;
    expect(tool.annotations.destructiveHint).toBe(true);
  });

  it("is not offered to a read-only token", async () => {
    const res = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctxFor(new FakeDb(), "read"));
    const names = (res!.result as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(names).toContain("list_target_companies");
    expect(names).not.toContain("upsert_target_company");
  });
});
