import type { Band, Level } from "./flow";

/**
 * Geometry for the Analytics flow (a Sankey diagram): where each node and band goes, in the
 * SVG's own units. Pure, so the page renders it on the server.
 *
 * Stage node `k` sits in column k. Its children stack downward from its top edge in column k+1:
 * the next stage first, then rejected, no reply, withdrawn, waiting (the band order of
 * lib/analytics/flow.ts). Applied spans the whole height; one application is `scale` units.
 */

export interface SankeyFrame {
  width: number;
  /** Height of the tallest column (applied's children, gaps included). */
  height: number;
  top: number;
  left: number;
  right: number;
  nodeWidth: number;
  gap: number;
}

export interface SankeyNode {
  /** "<level>" for a stage, "<level>-<outcome>" for where some stopped. */
  id: string;
  level: Level;
  kind: "stage" | Band["to"];
  count: number;
  x: number;
  y: number;
  h: number;
}

export interface SankeyLink {
  id: string;
  kind: Band["to"];
  /** Top of the band where it leaves its source, and its thickness. */
  y0: number;
  h: number;
  d: string;
}

const MIN_H = 3;
const r = (n: number) => Math.round(n * 100) / 100;

export function sankeyLayout(applied: number, bands: Band[], f: SankeyFrame): { nodes: SankeyNode[]; links: SankeyLink[]; height: number } {
  if (applied <= 0) return { nodes: [], links: [], height: 0 };
  const firstColumn = bands.filter((b) => b.level === 0).length;
  const scale = (f.height - Math.max(firstColumn - 1, 0) * f.gap) / applied;
  const step = (f.width - f.left - f.right - f.nodeWidth) / 4;

  const root: SankeyNode = { id: "0", level: 0, kind: "stage", count: applied, x: f.left, y: f.top, h: applied * scale };
  const nodes: SankeyNode[] = [root];
  const links: SankeyLink[] = [];
  let parent: SankeyNode | undefined = root;

  for (const level of [0, 1, 2, 3] as Level[]) {
    if (!parent) break;
    const mine = bands.filter((b) => b.level === level);
    let y = parent.y;
    let out = 0;
    let next: SankeyNode | undefined;
    for (const b of mine) {
      const h = b.count * scale;
      const child: SankeyNode = {
        id: b.to === "next" ? String(level + 1) : b.id,
        level: (b.to === "next" ? level + 1 : level) as Level,
        kind: b.to === "next" ? "stage" : b.to,
        count: b.count,
        x: f.left + (level + 1) * step,
        y,
        h: Math.max(h, MIN_H),
      };
      nodes.push(child);
      if (b.to === "next") next = child;

      const x0 = parent.x + f.nodeWidth;
      const x1 = child.x;
      const y0 = parent.y + out;
      const xm = (x0 + x1) / 2;
      const y1 = child.y;
      const d = `M${r(x0)},${r(y0)}C${r(xm)},${r(y0)} ${r(xm)},${r(y1)} ${r(x1)},${r(y1)}L${r(x1)},${r(y1 + h)}C${r(xm)},${r(y1 + h)} ${r(xm)},${r(y0 + h)} ${r(x0)},${r(y0 + h)}Z`;
      links.push({ id: b.id, kind: b.to, y0, h, d });

      out += h;
      y += child.h + f.gap;
    }
    parent = next;
  }

  const height = Math.max(...nodes.map((n) => n.y + n.h));
  return { nodes, links, height };
}
