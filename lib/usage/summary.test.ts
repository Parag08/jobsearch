import { describe, it, expect } from "vitest";
import { usageSummary, USAGE_DAYS } from "./summary";

const e = (date: string, module: string, tokensIn: number, tokensOut: number, model = "m/small") => ({ date, module, model, tokensIn, tokensOut });

describe("usageSummary", () => {
  it("totals the window by job and by model, largest first, and ignores older days", () => {
    const s = usageSummary(
      [e("2026-12-03", "cover-letter", 100, 50, "m/premium"), e("2026-12-02", "process-jd", 400, 100), e("2026-12-03", "process-jd", 10, 10), e("2026-10-01", "process-jd", 9999, 1)],
      "2026-12-03",
    );
    expect(s.days).toBe(USAGE_DAYS);
    expect(s.total).toEqual({ calls: 3, tokensIn: 510, tokensOut: 160 });
    expect(s.byModule.map((m) => [m.name, m.tokens, m.calls])).toEqual([["process-jd", 520, 2], ["cover-letter", 150, 1]]);
    expect(s.byModel.map((m) => m.name)).toEqual(["m/small", "m/premium"]);
    expect(s.today).toBe(170);
  });

  it("is empty for an empty ledger", () => {
    const s = usageSummary([], "2026-12-03");
    expect(s.total.calls).toBe(0);
    expect(s.byModule).toEqual([]);
  });
});
