import { describe, it, expect } from "vitest";
import type { Band } from "./flow";
import { sankeyLayout } from "./sankey";

const band = (level: Band["level"], to: Band["to"], count: number): Band => ({ id: `${level}-${to}`, level, to, count, ids: [] });
const frame = { width: 1000, height: 300, top: 40, left: 100, right: 120, nodeWidth: 12, gap: 20 };

describe("sankeyLayout", () => {
  const bands = [band(0, "next", 3), band(0, "rejected", 4), band(0, "waiting", 3), band(1, "next", 1), band(1, "waiting", 2), band(2, "waiting", 1)];
  const l = sankeyLayout(10, bands, frame);
  const node = (id: string) => l.nodes.find((n) => n.id === id)!;

  it("draws applied as one node the height of everything, and its children as a stack below the next stage", () => {
    expect(node("0").count).toBe(10);
    expect(node("0").h).toBeCloseTo(300 - 2 * 20);
    expect(node("1").y).toBe(node("0").y);
    expect(node("0-rejected").y).toBeCloseTo(node("1").y + node("1").h + 20);
    expect(node("0-waiting").y + node("0-waiting").h).toBeCloseTo(40 + 300);
  });

  it("puts each level one column to the right, terminals beside the next stage", () => {
    expect(node("0").x).toBe(100);
    expect(node("0-rejected").x).toBe(node("1").x);
    expect(node("2-waiting").x).toBeCloseTo(100 + 3 * ((1000 - 100 - 120 - 12) / 4));
    expect(node("1").x - node("0").x).toBeCloseTo((1000 - 100 - 120 - 12) / 4);
  });

  it("gives one link per band, as wide as its share, leaving its source in order", () => {
    expect(l.links.map((k) => k.id)).toEqual(bands.map((b) => b.id));
    const s = node("0").h / 10;
    expect(l.links[1]!.y0).toBeCloseTo(node("0").y + 3 * s);
    expect(l.links[1]!.h).toBeCloseTo(4 * s);
    expect(l.links[0]!.d.startsWith(`M${100 + 12},40`)).toBe(true);
  });

  it("keeps a sliver for a single application and reports the drawing's height", () => {
    expect(node("2-waiting").h).toBeGreaterThanOrEqual(3);
    expect(l.height).toBeGreaterThanOrEqual(40 + 300);
  });

  it("draws nothing without applications", () => {
    expect(sankeyLayout(0, [], frame)).toEqual({ nodes: [], links: [], height: 0 });
  });
});
