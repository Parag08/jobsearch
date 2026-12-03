import { describe, it, expect } from "vitest";
import { backupName, backupTables, BACKUP_KEEP, toPrune } from "./plan";

describe("backup plan", () => {
  it("backs up every user table except what can be rebuilt or must not leave the database", () => {
    const t = backupTables(["contacts", "interview_answers", "sourced_jobs", "api_tokens", "ai_calls", "schema_migrations", "profiles"]);
    expect(t).toEqual(["contacts", "interview_answers", "profiles"]);
  });

  it("names a dump by its UTC date", () => {
    expect(backupName(new Date("2026-12-03T19:40:00Z"))).toBe("jobsearch-2026-12-03.json.gz");
  });

  it("prunes all but the newest dumps and never touches other files", () => {
    const names = Array.from({ length: BACKUP_KEEP + 3 }, (_, i) => `jobsearch-2026-11-${String(i + 1).padStart(2, "0")}.json.gz`);
    expect(toPrune([...names, "notes.txt"])).toEqual(names.slice(0, 3));
    expect(toPrune(names.slice(0, 5))).toEqual([]);
  });
});
