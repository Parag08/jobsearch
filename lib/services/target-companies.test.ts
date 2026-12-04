import { describe, expect, it } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { listTargetCompanies, upsertTargetCompany } from "./target-companies";

const today = "2026-12-04";
const fit = { roleFamily: "FDE", roleNeed: "posted", sponsorSignal: "strong", routeIn: "INSEAD alumni", note: "Applied AI team" } as const;

function setup() {
  const db = new FakeDb();
  db.seed("sourcing_companies", [
    { id: "old", user_id: "u", active: true, name: "Harbour", identity: "harbour", website: null, research: [], research_version: 0, research_requested: false },
    { id: "gone", user_id: "u", active: false, name: "Quay", identity: "quay", website: "https://quay.example.com", research: [], research_version: 0, research_requested: false },
    { id: "other", user_id: "v", active: true, name: "Pier", identity: "pier", website: null, research: [], research_version: 0, research_requested: false },
  ]);
  return db;
}

describe("target companies with a hiring fit", () => {
  it("adds a new company as an active target with its fit", async () => {
    const db = setup();
    const r = await upsertTargetCompany(db, "u", { name: "Lighthouse AI", website: "https://lighthouse.example.com", ...fit }, today);
    expect(r.created).toBe(true);
    expect(r.company).toMatchObject({ name: "Lighthouse AI", website: "https://lighthouse.example.com", active: true,
      fit: { ...fit, assessedAt: today } });
    expect(db.rows("sourcing_companies").filter((c) => c.user_id === "u")).toHaveLength(3);
  });

  it("updates the fit of an existing target without duplicating it, and fills a missing website", async () => {
    const db = setup();
    const r = await upsertTargetCompany(db, "u", { name: "harbour", website: "https://harbour.example.com", ...fit, roleNeed: "likely" }, today);
    expect(r.created).toBe(false);
    expect(r.company).toMatchObject({ id: "old", website: "https://harbour.example.com", fit: { roleNeed: "likely" } });
    expect(db.rows("sourcing_companies").filter((c) => c.user_id === "u")).toHaveLength(2);
  });

  it("brings a removed target back when it is assessed again", async () => {
    const db = setup();
    const r = await upsertTargetCompany(db, "u", { name: "Quay", ...fit }, today);
    expect(r.company).toMatchObject({ id: "gone", active: true });
  });

  it("refuses a personal name or a non-public website", async () => {
    const db = setup();
    await expect(upsertTargetCompany(db, "u", { name: "", ...fit }, today)).rejects.toThrow();
    await expect(upsertTargetCompany(db, "u", { name: "Lighthouse", website: "http://localhost", ...fit }, today)).rejects.toThrow();
  });

  it("rejects marks outside the scales", async () => {
    const db = setup();
    await expect(upsertTargetCompany(db, "u", { name: "Lighthouse", ...fit, sponsorSignal: "yes" as never }, today)).rejects.toThrow();
  });

  it("lists only the user's active targets, best fit first, unassessed last", async () => {
    const db = setup();
    await upsertTargetCompany(db, "u", { name: "Lighthouse", ...fit, routeIn: null }, today);
    await upsertTargetCompany(db, "u", { name: "Beacon", ...fit }, today);
    const list = await listTargetCompanies(db, "u");
    expect(list.map((c) => c.name)).toEqual(["Beacon", "Lighthouse", "Harbour"]);
    expect(list[2]!.fit).toBeNull();
    expect(list.map((c) => c.rank)).toEqual([5, 4, -1]);
  });

  it("filters the list to one role family and to companies worth pursuing", async () => {
    const db = setup();
    await upsertTargetCompany(db, "u", { name: "Lighthouse", ...fit }, today);
    await upsertTargetCompany(db, "u", { name: "Beacon", ...fit, roleFamily: "PM" }, today);
    await upsertTargetCompany(db, "u", { name: "Buoy", ...fit, sponsorSignal: "unlikely" }, today);
    const list = await listTargetCompanies(db, "u", { roleFamily: "fde", targetsOnly: true });
    expect(list.map((c) => c.name)).toEqual(["Lighthouse"]);
  });
});
