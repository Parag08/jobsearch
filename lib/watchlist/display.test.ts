import { describe, it, expect } from "vitest";
import { atsLabel } from "./display";

describe("atsLabel", () => {
  it("names the boards we read daily", () => {
    expect(atsLabel("greenhouse")).toBe("Greenhouse");
    expect(atsLabel("smartrecruiters")).toBe("SmartRecruiters");
  });
  it("is null for a site we can't read, so the page says to check it by hand", () => {
    expect(atsLabel("unknown")).toBeNull();
  });
});
