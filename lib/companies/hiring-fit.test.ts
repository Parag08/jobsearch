import { describe, expect, it } from "vitest";
import { HiringFitSchema, fitFamilies, fitRank, fitRating, isTargetFit, matchesFamily, readHiringFit } from "./hiring-fit";

const base = { roleFamily: "FDE", roleNeed: "posted", sponsorSignal: "strong", routeIn: "INSEAD alumnus", note: null, assessedAt: "2026-12-04" } as const;

describe("hiring fit", () => {
  it("accepts the three marks and trims text", () => {
    const fit = HiringFitSchema.parse({ ...base, routeIn: "  warm contact  ", roleFamily: " FDE " });
    expect(fit).toMatchObject({ routeIn: "warm contact", roleFamily: "FDE" });
  });

  it("rejects values outside the scales, long text and a bad date", () => {
    expect(HiringFitSchema.safeParse({ ...base, roleNeed: "maybe" }).success).toBe(false);
    expect(HiringFitSchema.safeParse({ ...base, sponsorSignal: "yes" }).success).toBe(false);
    expect(HiringFitSchema.safeParse({ ...base, routeIn: "x".repeat(201) }).success).toBe(false);
    expect(HiringFitSchema.safeParse({ ...base, note: "x".repeat(601) }).success).toBe(false);
    expect(HiringFitSchema.safeParse({ ...base, assessedAt: "4 Dec" }).success).toBe(false);
    expect(HiringFitSchema.safeParse({ ...base, roleFamily: "" }).success).toBe(false);
  });

  it("ranks a posted role, a strong sponsor and a way in highest", () => {
    const best = fitRank(base);
    expect(best).toBe(5);
    expect(fitRank({ ...base, routeIn: null })).toBe(4);
    expect(fitRank({ ...base, roleNeed: "likely", sponsorSignal: "likely", routeIn: null })).toBe(2);
    expect(fitRank({ ...base, roleNeed: "none", sponsorSignal: "unlikely", routeIn: null })).toBe(0);
    expect(fitRank(null)).toBe(-1);
  });

  it("counts a company as a target only when it may hire for the family and may sponsor", () => {
    expect(isTargetFit(base)).toBe(true);
    expect(isTargetFit({ ...base, roleNeed: "likely", sponsorSignal: "likely" })).toBe(true);
    expect(isTargetFit({ ...base, roleNeed: "none" })).toBe(false);
    expect(isTargetFit({ ...base, sponsorSignal: "unlikely" })).toBe(false);
    expect(isTargetFit(null)).toBe(false);
  });

  it("matches the role family without caring about case or spacing", () => {
    expect(matchesFamily(base, "fde")).toBe(true);
    expect(matchesFamily(base, "Product Manager")).toBe(false);
    expect(matchesFamily(null, "fde")).toBe(false);
  });

  it("lists the families in use, most common first, with one spelling each", () => {
    const fits = [base, { ...base, roleFamily: "fde" }, { ...base, roleFamily: "PM" }, null];
    expect(fitFamilies(fits)).toEqual([{ family: "FDE", count: 2 }, { family: "PM", count: 1 }]);
  });

  it("reads stored columns back, and treats a row with no marks as unassessed", () => {
    expect(readHiringFit({ role_family: "FDE", role_need: "posted", sponsor_signal: "strong", route_in: null, fit_note: null, fit_assessed_at: "2026-12-04" }))
      .toEqual({ ...base, routeIn: null });
    expect(readHiringFit({ role_family: null, role_need: null, sponsor_signal: null, route_in: null, fit_note: null, fit_assessed_at: null })).toBeNull();
    expect(readHiringFit({ role_family: "FDE", role_need: "bogus", sponsor_signal: "strong", route_in: null, fit_note: null, fit_assessed_at: "2026-12-04" })).toBeNull();
  });

  it("gives a visible rating out of 5 with what it is made of", () => {
    expect(fitRating(base)).toEqual({ score: 5, label: "5/5", title: "Role posted (2) + Sponsors (2) + way in (1)" });
    expect(fitRating({ ...base, roleNeed: "likely", sponsorSignal: "likely", routeIn: null }))
      .toEqual({ score: 2, label: "2/5", title: "Likely to hire (1) + Likely sponsors (1) + no way in yet (0)" });
    expect(fitRating(null)).toBeNull();
  });
});
