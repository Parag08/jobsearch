import { describe, it, expect } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { FakeLlm } from "../adapters/llm";
import { listApplications, getJdRaw, insertApplication } from "../repos/applications";
import { readPostingInto } from "./save-to-pipeline";

const NOW = "2026-11-20T09:00:00Z";
const U = "u1";

async function setup(jdRaw: string | null = null) {
  const db = new FakeDb();
  const { id: applicationId } = await insertApplication(db, U, {
    company: "Kestrel AI",
    role: "Senior PM",
    sectorId: null,
    stage: "saved",
    closedReason: null,
    jdExtract: null,
    cvVersionId: null,
    referralContactId: null,
    nextAction: null,
    savedAt: NOW.slice(0, 10),
    appliedAt: null,
    updatedAt: NOW,
  }, jdRaw);
  const llm = new FakeLlm();
  llm.stubJdExtract({
    company: "Kestrel AI",
    role: "Senior PM",
    roleFamily: "product-management",
    sectorPath: ["Product", "Singapore"],
    skills: ["roadmap"],
    keywords: [],
    seniority: "senior",
    visaNote: null,
    location: "Singapore",
  });
  const built: string[] = [];
  const deps = {
    db,
    llm,
    buildCv: async (id: string) => {
      built.push(id);
    },
  };
  return { db, deps, built, applicationId };
}

describe("readPostingInto", () => {
  it("reads a pasted posting into an unread application and builds its CV, keeping company and role", async () => {
    const { db, deps, built, applicationId } = await setup();
    const r = await readPostingInto(deps, U, applicationId, "Senior PM\nCompany: Kestrel AI\n\nOwn the payments roadmap.");
    expect(r).toEqual({ read: true });
    const [app] = await listApplications(db, U);
    expect(app.jdExtract?.roleFamily).toBe("product-management");
    expect(app).toMatchObject({ company: "Kestrel AI", role: "Senior PM" });
    expect(await getJdRaw(db, U, app.id)).toContain("payments roadmap");
    expect(built).toEqual([app.id]);
  });

  it("reads the kept text again when no paste is given", async () => {
    const { db, deps, applicationId } = await setup("Senior PM\nCompany: Kestrel AI\n\nOwn the payments roadmap in Singapore.");
    expect(await readPostingInto(deps, U, applicationId, "")).toEqual({ read: true });
    expect((await listApplications(db, U))[0].jdExtract).not.toBeNull();
  });

  it("says what is missing instead of throwing", async () => {
    const { deps, applicationId } = await setup();
    expect(await readPostingInto(deps, U, applicationId, "  ")).toEqual({ read: false, error: "Paste the posting's text first." });
    const llm = Object.assign(Object.create(deps.llm), { extractJd: async () => { throw new Error("down"); } }) as typeof deps.llm;
    expect(await readPostingInto({ ...deps, llm }, U, applicationId, "Some posting")).toEqual({
      read: false,
      error: "The posting couldn't be read just now. It's saved: try again in a moment.",
    });
  });

  it("refuses an over-long paste before storing it or calling the model", async () => {
    const { db, deps, built, applicationId } = await setup();
    const callsBefore = deps.llm.calls.length;
    const r = await readPostingInto(deps, U, applicationId, "x".repeat(100_000));
    expect(r.read).toBe(false);
    expect(r.read === false && r.error).toMatch(/too long/);
    expect(deps.llm.calls.length).toBe(callsBefore);
    expect(await getJdRaw(db, U, applicationId)).toBeFalsy();
    expect(built).toEqual([]);
  });
});
