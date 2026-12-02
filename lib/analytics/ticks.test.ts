import { describe, it, expect } from "vitest";
import { niceTicks } from "./ticks";

describe("niceTicks", () => {
  it("covers the peak with at most four steps of 1, 2 or 5 times a power of ten", () => {
    expect(niceTicks(26)).toEqual([0, 10, 20, 30]);
    expect(niceTicks(20)).toEqual([0, 5, 10, 15, 20]);
    expect(niceTicks(5)).toEqual([0, 2, 4, 6]);
    expect(niceTicks(4)).toEqual([0, 1, 2, 3, 4]);
    expect(niceTicks(130)).toEqual([0, 50, 100, 150]);
  });

  it("draws one step for an empty or single-count chart", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(1)).toEqual([0, 1]);
  });
});
