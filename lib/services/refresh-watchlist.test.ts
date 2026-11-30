import { describe, it, expect } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { insertApplication, type NewApplication } from "../repos/applications";
import { insertContact } from "../repos/contacts";
import { saveProfile } from "../repos/profiles";
import { insertBullets, insertProject } from "../repos/projects";
import { saveSector } from "../repos/sectors";
import { listSourcedJobs, upsertSourcedJobs } from "../repos/sourced-jobs";
import { addWatchlistEntry } from "../repos/watchlist";
import { FakeBoardFetcher } from "../watchlist/fetcher";
import { newWatchlistEntry } from "../watchlist/types";
import { refreshWatchlist } from "./refresh-watchlist";
import { connectSourcingBoard } from "../repos/sourcing";
import { loadDailySourcing } from "./daily-sourcing";

const TODAY = "2026-09-10";

const appliedTo: NewApplication = {
  company: "Acme Corp",
  role: "Head of Product",
  sectorId: null,
  stage: "closed",
  closedReason: "lost",
  jdExtract: null,
  cvVersionId: null,
  referralContactId: null,
  nextAction: null,
  savedAt: "2026-07-01",
  appliedAt: "2026-07-02",
  updatedAt: "2026-08-01T00:00:00Z",
};

/** Greenhouse board for Acme: 3 postings, one already applied to, one duplicated on Lever below. */
const acmeBoard = {
  jobs: [
    { id: 1, title: "Senior Product Manager, Platform", absolute_url: "https://boards.greenhouse.io/acmecorp/jobs/1?gh_src=x", location: { name: "Singapore" }, updated_at: "2026-09-01T00:00:00Z" },
    { id: 2, title: "Head of Product", absolute_url: "https://boards.greenhouse.io/acmecorp/jobs/2", location: { name: "Singapore" }, updated_at: "2026-09-01T00:00:00Z" },
    { id: 3, title: "Senior Associate, TIG", absolute_url: "https://boards.greenhouse.io/acmecorp/jobs/3", location: { name: "London" }, updated_at: "2026-09-01T00:00:00Z" },
  ],
};

/** Lever board for Beta: one posting whose hostedUrl is the SAME role as Acme job 1 (mirrored listing). */
const betaBoard = [
  { id: "b1", text: "Product Lead", hostedUrl: "https://jobs.lever.co/beta-labs/b1", categories: { location: "Singapore" }, createdAt: 1756684800000 },
  { id: "b2", text: "Mirror", hostedUrl: "https://boards.greenhouse.io/acmecorp/jobs/1/", categories: { location: "Singapore" }, createdAt: 1756684800000 },
];

async function seed(db: FakeDb) {
  db.seed("sourcing_companies", ["Acme Corp", "Beta Labs", "Gamma Inc", "Paused Co"].map((name) => ({
    name, user_id: "u1", active: name !== "Paused Co", identity: name.toLowerCase(),
  })));
  const acme = await addWatchlistEntry(db, "u1", newWatchlistEntry("Acme Corp", "https://boards.greenhouse.io/acmecorp", TODAY));
  const beta = await addWatchlistEntry(db, "u1", newWatchlistEntry("Beta Labs", "https://jobs.lever.co/beta-labs", TODAY));
  const broken = await addWatchlistEntry(db, "u1", newWatchlistEntry("Gamma Inc", "https://jobs.ashbyhq.com/gamma", TODAY));
  const paused = await addWatchlistEntry(db, "u1", { ...newWatchlistEntry("Paused Co", "https://jobs.lever.co/paused", TODAY), active: false });
  await insertApplication(db, "u1", appliedTo);
  const project = await insertProject(db, "u1", { name: "P", org: "Prev Co", dates: null, role: null, narrative: "", outcomes: [], skills: [], sectorTags: [] });
  await insertBullets(db, "u1", project.id, [{ roleFamily: "product-management", text: "Shipped the platform roadmap", skills: ["product", "roadmap"] }]);
  await saveSector(db, "u1", { id: "s", path: ["IT", "AI", "Singapore"], skills: {}, companies: [], titles: [], jdCount: 1, summary: "" });
  return { acme, beta, broken, paused };
}

describe("refreshWatchlist", () => {
  it("replaces just the selected board, ignoring responses from an in-flight check of it", async () => {
    const db = new FakeDb();
    const { acme } = await seed(db);
    const sibling = await addWatchlistEntry(db, "u1", newWatchlistEntry("Acme Corp", "https://boards.greenhouse.io/acme-sibling", TODAY));
    const siblingBoard = { jobs: [{ ...acmeBoard.jobs[0]!, id: 44, title: "Product Lead, Growth",
      absolute_url: "https://boards.greenhouse.io/acme-sibling/jobs/44" }] };
    await refreshWatchlist({ db, fetcher: new FakeBoardFetcher({ [acme.id]: acmeBoard, [sibling.id]: siblingBoard }) }, "u1", TODAY);
    const company = db.rows("sourcing_companies").find((row) => row.name === "Acme Corp")!;
    await upsertSourcedJobs(db, "u1", [{
      source: "greenhouse", externalId: "legacy", title: "Product Director", company: " ACME   CORP ", companyId: company.id,
      location: "Singapore", url: null, postedAt: null, score: 0, status: "new",
    }]);
    expect((await loadDailySourcing(db, "u1")).available.map((job) => job.externalId)).toEqual(expect.arrayContaining(["1", "legacy"]));
    const oldCheck = {
      async fetchBoard(entry: typeof acme) {
        if (entry.id === acme.id) {
          await connectSourcingBoard(db, "u1", company, "https://jobs.lever.co/acme-new", TODAY, acme.id);
          return acmeBoard;
        }
        if (entry.id === sibling.id) return siblingBoard;
        throw new Error("No fixture for this board");
      },
    };
    await refreshWatchlist({ db, fetcher: oldCheck }, "u1", TODAY);
    expect(db.rows("watchlist").find((row) => row.id === acme.id)).toMatchObject({
      token: "acme-new", last_success_at: null, last_attempt_at: null,
    });
    const available = (await loadDailySourcing(db, "u1")).available.map((job) => job.externalId);
    expect(available).not.toContain("1");
    expect(available).not.toContain("legacy");
    expect(available).toContain("44");
    const stored = await listSourcedJobs(db, "u1");
    expect(stored.filter((job) => ["1", "legacy"].includes(job.externalId ?? "")).map((job) => job.status))
      .toEqual(["closed", "closed"]);
  });

  it("fetches every active board, dedupes across sources, skips the pipeline, scores and upserts", async () => {
    const db = new FakeDb();
    const { acme, beta, broken, paused } = await seed(db);
    const fetcher = new FakeBoardFetcher({ [acme.id]: acmeBoard, [beta.id]: betaBoard }, { [broken.id]: "HTTP 500" });

    const result = await refreshWatchlist({ db, fetcher }, "u1", TODAY);

    expect(fetcher.calls.map((e) => e.id).sort()).toEqual([acme.id, beta.id, broken.id].sort());
    expect(fetcher.calls.map((e) => e.id)).not.toContain(paused.id);
    expect(result).toMatchObject({ fetched: 5, deduped: 1, excluded: 1, upserted: 3 });
    expect(result.failures).toEqual([{ entryId: broken.id, company: "Gamma Inc", error: "HTTP 500" }]);

    const stored = await listSourcedJobs(db, "u1");
    expect(stored.map((j) => j.title).sort()).toEqual(["Product Lead", "Senior Associate, TIG", "Senior Product Manager, Platform"]);
    expect(stored.every((j) => typeof j.score === "number")).toBe(true);
    // target-company boost: every stored job is at a watchlist company, so all clear the boost floor
    expect(Math.min(...stored.map((j) => j.score!))).toBeGreaterThanOrEqual(45);
    // and the title-overlap job at the target company outranks the zero-overlap one
    const byTitle = Object.fromEntries(stored.map((j) => [j.title, j.score]));
    expect(byTitle["Senior Product Manager, Platform"]).toBeGreaterThan(byTitle["Senior Associate, TIG"]!);
  });

  it("one failing board never aborts the others, and all-failing yields zero counts with every failure listed", async () => {
    const db = new FakeDb();
    const { acme, beta, broken } = await seed(db);
    const fetcher = new FakeBoardFetcher({}, { [acme.id]: "a", [beta.id]: "b", [broken.id]: "c" });
    const result = await refreshWatchlist({ db, fetcher }, "u1", TODAY);
    expect(result).toMatchObject({ fetched: 0, deduped: 0, excluded: 0, upserted: 0 });
    expect(result.failures.map((f) => f.error).sort()).toEqual(["a", "b", "c"]);
    expect(await listSourcedJobs(db, "u1")).toEqual([]);
  });

  it("re-running is idempotent: the same postings update in place, never duplicate", async () => {
    const db = new FakeDb();
    const { acme } = await seed(db);
    const fetcher = new FakeBoardFetcher({ [acme.id]: acmeBoard });
    await refreshWatchlist({ db, fetcher }, "u1", TODAY);
    const again = await refreshWatchlist({ db, fetcher }, "u1", TODAY);
    expect(again.upserted).toBe(2);
    expect(await listSourcedJobs(db, "u1")).toHaveLength(2);
  });

  it("re-running keeps the user's decisions: dismissed stays dismissed, shortlisted stays shortlisted", async () => {
    const db = new FakeDb();
    const { acme } = await seed(db);
    const fetcher = new FakeBoardFetcher({ [acme.id]: acmeBoard });
    await refreshWatchlist({ db, fetcher }, "u1", TODAY);
    const [a, b] = await listSourcedJobs(db, "u1");
    db.patchRows("sourced_jobs", { user_id: "u1", id: a!.id }, { status: "dismissed" });
    db.patchRows("sourced_jobs", { user_id: "u1", id: b!.id }, { status: "shortlisted" });
    await refreshWatchlist({ db, fetcher }, "u1", TODAY);
    const byId = Object.fromEntries((await listSourcedJobs(db, "u1")).map((j) => [j.id, j.status]));
    expect(byId[a!.id]).toBe("dismissed");
    expect(byId[b!.id]).toBe("shortlisted");
  });

  it("retires a role missing from its board on two refreshes, and brings it back if it reappears", async () => {
    const db = new FakeDb();
    const { acme } = await seed(db);
    await refreshWatchlist({ db, fetcher: new FakeBoardFetcher({ [acme.id]: acmeBoard }) }, "u1", TODAY);
    const withoutJob1 = { jobs: acmeBoard.jobs.filter((j) => j.id !== 1) };
    const gone = new FakeBoardFetcher({ [acme.id]: withoutJob1 });

    const first = await refreshWatchlist({ db, fetcher: gone }, "u1", TODAY);
    expect(first.retired).toBe(0);
    const second = await refreshWatchlist({ db, fetcher: gone }, "u1", TODAY);
    expect(second.retired).toBe(1);
    const status = async () =>
      (await listSourcedJobs(db, "u1")).find((j) => j.title === "Senior Product Manager, Platform")!.status;
    expect(await status()).toBe("closed");

    await refreshWatchlist({ db, fetcher: new FakeBoardFetcher({ [acme.id]: acmeBoard }) }, "u1", TODAY);
    expect(await status()).toBe("new");
  });

  it("a board that fails retires nothing from that board", async () => {
    const db = new FakeDb();
    const { acme } = await seed(db);
    await refreshWatchlist({ db, fetcher: new FakeBoardFetcher({ [acme.id]: acmeBoard }) }, "u1", TODAY);
    const success = db.rows("watchlist").find((b) => b.id === acme.id)?.last_success_at;
    expect(success).toBeTruthy();
    const failing = new FakeBoardFetcher({}, { [acme.id]: "HTTP 503" });
    await refreshWatchlist({ db, fetcher: failing }, "u1", TODAY);
    const last = await refreshWatchlist({ db, fetcher: failing }, "u1", TODAY);
    expect(last.retired).toBe(0);
    expect(db.rows("watchlist").find((b) => b.id === acme.id)).toMatchObject({
      last_success_at: success, last_attempt_at: expect.any(String), last_check_failed: true,
    });
    expect((await listSourcedJobs(db, "u1")).every((j) => j.status === "new")).toBe(true);
  });

  it("boosts with the network signal too, and works with no sector node (neutral node)", async () => {
    const db = new FakeDb();
    db.seed("sourcing_companies", [{ name: "Acme Corp", user_id: "u1", active: true, identity: "acme corp" }]);
    const acme = await addWatchlistEntry(db, "u1", newWatchlistEntry("Acme Corp", "https://boards.greenhouse.io/acmecorp", TODAY));
    await insertContact(db, "u1", { name: "Friend", network: null, company: "Acme Corp", role: null, location: null, warmth: "warm", status: "met", interests: [], nextFollowup: null });
    const fetcher = new FakeBoardFetcher({ [acme.id]: { jobs: [acmeBoard.jobs[2]] } });
    const result = await refreshWatchlist({ db, fetcher }, "u1", TODAY);
    expect(result.upserted).toBe(1);
    const [job] = await listSourcedJobs(db, "u1");
    expect(job!.score).toBe(45 + 30); // declared target + a contact at the company; no sector, no title, no geo
  });

  it("does not disturb jobs sourced by other feeds (adzuna rows stay untouched)", async () => {
    const db = new FakeDb();
    const { acme } = await seed(db);
    await upsertSourcedJobs(db, "u1", [{ source: "adzuna", externalId: "z1", title: "Other", company: "Elsewhere", location: null, url: null, postedAt: null, score: 10, status: "new" }]);
    await refreshWatchlist({ db, fetcher: new FakeBoardFetcher({ [acme.id]: acmeBoard }) }, "u1", TODAY);
    const adzuna = (await listSourcedJobs(db, "u1")).filter((j) => j.source === "adzuna");
    expect(adzuna).toHaveLength(1);
    expect(adzuna[0]?.score).toBe(10);
  });

  it("keeps only roles in the profile's target cities and titles, and counts what it filtered", async () => {
    const db = new FakeDb();
    const { acme, beta } = await seed(db);
    await saveProfile(db, {
      userId: "u1",
      displayName: "U",
      targetGeos: ["Singapore"],
      roleFamilies: [],
      targetTitles: ["product manager", "product lead"],
      excludedTitles: ["designer"],
      networks: [],
      visaContext: null,
      premiumLlmBudgetUsdMonth: 0,
      contactLines: [],
      cvExtras: [],
    });
    const designer = { id: 4, title: "Senior Product Designer", absolute_url: "https://boards.greenhouse.io/acmecorp/jobs/4", location: { name: "Singapore" }, updated_at: "2026-09-01T00:00:00Z" };
    const fetcher = new FakeBoardFetcher({ [acme.id]: { jobs: [...acmeBoard.jobs, designer] }, [beta.id]: betaBoard });

    const result = await refreshWatchlist({ db, fetcher }, "u1", TODAY);

    // London "Senior Associate" (city), the designer (excluded), and "Head of Product" and "Mirror"
    // (no target phrase) go
    expect(result).toMatchObject({ fetched: 6, filtered: 4 });
    const stored = await listSourcedJobs(db, "u1");
    expect(stored.map((j) => j.title).sort()).toEqual(["Product Lead", "Senior Product Manager, Platform"]);
  });

  it("a profile with no targets filters nothing", async () => {
    const db = new FakeDb();
    const { acme, beta } = await seed(db);
    const fetcher = new FakeBoardFetcher({ [acme.id]: acmeBoard, [beta.id]: betaBoard });
    const result = await refreshWatchlist({ db, fetcher }, "u1", TODAY);
    expect(result.filtered).toBe(0);
  });
});
