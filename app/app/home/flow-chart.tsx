"use client";

import Link from "next/link";
import { useState } from "react";
import styles from "./analytics.module.css";

/**
 * The Analytics flow (Overview › Analytics). Geometry comes from the server
 * (lib/analytics/sankey.ts); this only keeps which band is chosen. Every band can be chosen
 * from the list beside it too, so the chart never depends on a pointer.
 */

export interface ChartBand {
  id: string;
  from: string;
  to: string;
  count: number;
  /** CSS colour for the band and its swatch; null = still waiting (hatched / hollow). */
  tone: string | null;
  kind: string;
  d: string;
  apps: { id: string; company: string; role: string; date: string }[];
}

export interface ChartNode {
  id: string;
  x: number;
  y: number;
  h: number;
  tone: string | null;
}

export interface ChartLabel {
  id: string;
  x: number;
  y: number;
  anchor: "start" | "end";
  name: string;
  sub: string;
  /** One line beside the node, rather than name over number. */
  inline: boolean;
}

export function FlowChart({
  width,
  height,
  nodeWidth,
  bands,
  nodes,
  labels,
  summary,
}: {
  width: number;
  height: number;
  nodeWidth: number;
  bands: ChartBand[];
  nodes: ChartNode[];
  labels: ChartLabel[];
  summary: string;
}) {
  const [sel, setSel] = useState(bands[0]?.id ?? "");
  const chosen = bands.find((b) => b.id === sel) ?? bands[0];

  return (
    <>
      <div className={styles.chart}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary}>
          <defs>
            <pattern id="flow-wait" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" style={{ fill: "var(--surface)" }} />
              <rect width="2" height="6" style={{ fill: "var(--ink-faint)" }} />
            </pattern>
          </defs>
          {bands.map((b) => (
            <path
              key={b.id}
              d={b.d}
              className={styles.band}
              data-kind={b.kind}
              data-on={b.id === chosen?.id ? "" : undefined}
              style={{ fill: b.tone ?? "url(#flow-wait)" }}
              onClick={() => setSel(b.id)}
            >
              <title>{`${b.from} → ${b.to}: ${b.count}`}</title>
            </path>
          ))}
          {nodes.map((n) =>
            n.tone ? (
              <rect key={n.id} x={n.x} y={n.y} width={nodeWidth} height={n.h} rx={3} style={{ fill: n.tone }} />
            ) : (
              <rect
                key={n.id}
                x={n.x + 0.75}
                y={n.y + 0.75}
                width={nodeWidth - 1.5}
                height={Math.max(n.h - 1.5, 1.5)}
                rx={3}
                style={{ fill: "var(--surface)", stroke: "var(--ink-faint)", strokeWidth: 1.5, strokeDasharray: "3 2" }}
              />
            ),
          )}
          {labels.map((l) =>
            l.inline ? (
              <text key={l.id} x={l.x} y={l.y + 4.5} textAnchor={l.anchor} className={styles.nodeSub}>
                <tspan className={styles.inlineName}>{l.name}</tspan>
                <tspan dx={6}>{l.sub}</tspan>
              </text>
            ) : (
              <g key={l.id}>
                <text x={l.x} y={l.y} textAnchor={l.anchor} className={styles.nodeLabel}>
                  {l.name}
                </text>
                <text x={l.x} y={l.y + 16} textAnchor={l.anchor} className={styles.nodeSub}>
                  {l.sub}
                </text>
              </g>
            ),
          )}
        </svg>
      </div>

      <div className={styles.detail}>
        <div>
          <h3 className={styles.detailTitle}>Every band</h3>
          <ul className={styles.bands}>
            {bands.map((b) => (
              <li key={b.id}>
                <button type="button" className={styles.bandButton} aria-pressed={b.id === chosen?.id} onClick={() => setSel(b.id)}>
                  <span
                    className={styles.swatch}
                    data-hollow={b.tone ? undefined : ""}
                    style={b.tone ? ({ "--tone": b.tone } as React.CSSProperties) : undefined}
                  />
                  <span>
                    {b.from} → <b>{b.to}</b>
                  </span>
                  <span>{b.count}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {chosen && (
          <div aria-live="polite">
            <h3 className={styles.detailTitle}>
              {chosen.from} → {chosen.to} <span>· {chosen.count === 1 ? "1 application" : `${chosen.count} applications`}</span>
            </h3>
            <ul className={styles.apps}>
              {chosen.apps.map((a) => (
                <li key={a.id}>
                  <Link href={`/app/applications/${a.id}`} className={styles.app}>
                    <span className={styles.mono} aria-hidden="true">
                      {a.company.charAt(0).toUpperCase()}
                    </span>
                    <span>
                      <b>{a.company}</b>
                      <span>{a.role}</span>
                    </span>
                    <span>{a.date}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
