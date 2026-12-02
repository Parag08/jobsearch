import Link from "next/link";
import type { Application } from "@/lib/types";
import type { StageEvent } from "@/lib/repos/stage-events";
import { pipelineFlow, weeklyApplied, type Band, type Channel, type Level } from "@/lib/analytics/flow";
import { sankeyLayout } from "@/lib/analytics/sankey";
import { niceTicks } from "@/lib/analytics/ticks";
import { familyKey, roleFamilies } from "@/lib/insights/role-insights";
import { familyLabel } from "@/lib/pipeline-display";
import jobBoards from "@/data/analytics/job-boards.json";
import ui from "../ui.module.css";
import styles from "./analytics.module.css";
import { FlowChart, type ChartBand, type ChartLabel, type ChartNode } from "./flow-chart";

/**
 * Overview › Analytics: where your applications went (docs/DESIGN.md section 5, "Overview").
 * Rules only (lib/analytics/flow.ts), drawn on the server (lib/analytics/sankey.ts); the
 * client part only remembers the chosen band. Rejected is grey, never red; the copy counts
 * what you sent and what moved, never a verdict on you.
 */

export type Range = "30" | "90" | "all";
export const RANGES: { id: Range; label: string }[] = [
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
  { id: "all", label: "All time" },
];

const LEVEL_NAME = ["Applied", "Shortlisted", "Interviewed", "Final round", "Offer"] as const;
const LEVEL_TONE = ["var(--stage-applied)", "var(--stage-screening)", "var(--stage-interview)", "var(--stage-case)", "var(--stage-offer)"] as const;
const END_NAME: Record<Exclude<Band["to"], "next">, string> = { rejected: "Rejected", noReply: "No reply", withdrawn: "Withdrawn", waiting: "Waiting" };
const END_TONE: Record<Exclude<Band["to"], "next">, string | null> = {
  rejected: "var(--stage-closed)",
  noReply: "var(--stage-saved)",
  withdrawn: "var(--line-strong)",
  waiting: null,
};
const CHANNEL_NAME: Record<Channel, string> = { referral: "Referral", careers: "Company careers page", board: "Job board", unknown: "Not recorded" };
/** The week chart's width bound: older weeks fold off the left. */
const MAX_WEEKS = 26;
const FRAME = { width: 1088, height: 340, top: 48, left: 104, right: 140, nodeWidth: 12, gap: 18 };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const shortDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const minusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export function analyticsHref(o: { range: Range; family?: string }): string {
  const q = new URLSearchParams({ tab: "analytics" });
  if (o.range !== "all") q.set("range", o.range);
  if (o.family) q.set("family", o.family);
  return `/app/home?${q}`;
}

export function AnalyticsTab({
  apps,
  events,
  today,
  range,
  family,
  noReplyDays,
}: {
  apps: Application[];
  events: StageEvent[];
  today: string;
  range: Range;
  family?: string;
  noReplyDays?: number;
}) {
  const families = roleFamilies(apps);
  const picked = family && families.some((f) => f.family === family) ? family : undefined;
  const mine = picked ? apps.filter((a) => a.jdExtract && familyKey(a.jdExtract.roleFamily) === picked) : apps;
  const since = range === "all" ? undefined : minusDays(today, Number(range));
  const flow = pipelineFlow(
    mine.map((a) => ({ id: a.id, stage: a.stage, closedReason: a.closedReason, appliedAt: a.appliedAt, referralContactId: a.referralContactId, applyUrl: a.applyUrl })),
    events,
    { today, since, noReplyDays, jobBoardHosts: jobBoards.hosts },
  );
  const t = flow.totals;
  const rangeText = range === "all" ? "" : ` in the last ${range} days`;

  const filters = (
    <div className={styles.filters}>
      {RANGES.map((r) => (
        <Link key={r.id} href={analyticsHref({ range: r.id, family: picked })} className={styles.chip} aria-current={r.id === range ? "true" : undefined} scroll={false}>
          {r.label}
        </Link>
      ))}
      {families.length > 1 && (
        <>
          <span className={styles.chipGap} aria-hidden="true" />
          <Link href={analyticsHref({ range })} className={styles.chip} aria-current={!picked ? "true" : undefined} scroll={false}>
            Every role
          </Link>
          {families.map((f) => (
            <Link key={f.family} href={analyticsHref({ range, family: f.family })} className={styles.chip} aria-current={f.family === picked ? "true" : undefined} scroll={false}>
              {familyLabel(f.family)}
            </Link>
          ))}
        </>
      )}
    </div>
  );

  if (t.applied === 0) {
    return (
      <>
        {filters}
        <p className={ui.empty}>
          {apps.some((a) => a.appliedAt)
            ? `No applications started${rangeText}. Pick a longer range to see the rest.`
            : "Your flow fills in once you have applied. Mark an application applied and this shows where each one goes: shortlisted, interviewed, rejected or still waiting."}{" "}
          {!apps.some((a) => a.appliedAt) && <Link href="/app">Open the pipeline</Link>}
        </p>
      </>
    );
  }

  // ---- the flow
  const layout = sankeyLayout(t.applied, flow.bands, FRAME);
  const byId = new Map(mine.map((a) => [a.id, a]));
  const startOf = new Map(flow.entries.map((e) => [e.id, e.start]));
  const nameOf = (b: Band) => (b.to === "next" ? LEVEL_NAME[b.level + 1]! : END_NAME[b.to]);
  const toneOf = (b: Band) => (b.to === "next" ? LEVEL_TONE[b.level + 1]! : END_TONE[b.to]);
  const linkFor = new Map(layout.links.map((l) => [l.id, l]));
  const chartBands: ChartBand[] = flow.bands.map((b) => ({
    id: b.id,
    from: LEVEL_NAME[b.level],
    to: nameOf(b),
    count: b.count,
    tone: toneOf(b),
    kind: b.to,
    d: linkFor.get(b.id)!.d,
    apps: b.ids
      .map((id) => byId.get(id)!)
      .sort((x, y) => (startOf.get(y.id) ?? "").localeCompare(startOf.get(x.id) ?? ""))
      .map((a) => ({ id: a.id, company: a.company, role: a.role, date: shortDate(startOf.get(a.id) ?? a.savedAt) })),
  }));
  const reachedAt = (level: number) => flow.entries.filter((e) => e.level >= level).length;
  const hasOut = (level: number) => flow.bands.some((b) => b.level === level);
  const chartNodes: ChartNode[] = layout.nodes.map((n) => ({
    id: n.id,
    x: n.x,
    y: n.y,
    h: n.h,
    tone: n.kind === "stage" ? LEVEL_TONE[n.level] : END_TONE[n.kind as Exclude<Band["to"], "next">],
  }));
  const chartLabels: ChartLabel[] = layout.nodes.map((n): ChartLabel => {
    const mid = n.y + n.h / 2;
    if (n.id === "0") return { id: n.id, x: n.x - 10, y: mid - 6, anchor: "end", name: "Applied", sub: String(n.count), inline: false };
    if (n.kind === "stage") {
      const sub = `${n.count} · ${pct(n.count, reachedAt(n.level - 1))}% of previous`;
      return hasOut(n.level)
        ? { id: n.id, x: n.x, y: n.y - 22, anchor: "start", name: LEVEL_NAME[n.level], sub, inline: false }
        : { id: n.id, x: n.x + FRAME.nodeWidth + 8, y: mid, anchor: "start", name: LEVEL_NAME[n.level], sub, inline: true };
    }
    return { id: n.id, x: n.x + FRAME.nodeWidth + 8, y: mid, anchor: "start", name: END_NAME[n.kind as Exclude<Band["to"], "next">], sub: String(n.count), inline: true };
  });
  const summary = `Flow of ${plural(t.applied, "application")}: ${t.shortlisted} shortlisted, ${t.interviewed} interviewed, ${t.finalRound} final round, ${plural(t.offers, "offer")}; ${t.rejected} rejected, ${t.noReply} no reply, ${t.withdrawn} withdrawn, ${t.waiting} still waiting.`;

  // ---- headline sentence
  const known = flow.channels.filter((c) => c.channel !== "unknown");
  const best = known.length > 1 ? [...known].sort((a, b) => b.shortlisted / b.applied - a.shortlisted / a.applied)[0] : undefined;
  const lead =
    t.shortlisted > 0 ? (
      <>
        <b>
          {t.shortlisted} of {t.applied}
        </b>{" "}
        applications{rangeText} got past the CV.
        {best && best.shortlisted > 0 && ` ${CHANNEL_NAME[best.channel]} did best: ${best.shortlisted} of ${best.applied}.`}
      </>
    ) : (
      <>
        <b>{plural(t.applied, "application")}</b> out{rangeText}. None has moved past the CV yet; each one you send is a new chance.
      </>
    );

  // ---- stage by stage
  const steps = ([0, 1, 2, 3] as Level[])
    .filter((l) => reachedAt(l) > 0)
    .map((l) => {
      const of = reachedAt(l);
      const next = reachedAt(l + 1);
      const here = flow.bands.filter((b) => b.level === l && b.to !== "next");
      const ends = here.map((b) => `${b.count} ${END_NAME[b.to as Exclude<Band["to"], "next">].toLowerCase()}`);
      const stopped = here.filter((b) => b.to !== "waiting").reduce((n, b) => n + b.count, 0);
      return { l, of, next, stopped: stopped / of, ends };
    });
  // The drop-off is where the largest share STOPPED (rejected, no reply, withdrawn); still waiting is not a drop.
  const worst = steps.reduce<(typeof steps)[number] | undefined>((hi, s) => (s.stopped > (hi?.stopped ?? 0) ? s : hi), undefined);
  const drop = steps.length > 1 ? worst : undefined;

  // ---- weeks
  const weeks = weeklyApplied(flow.entries.map((e) => e.start), today, { since, maxWeeks: MAX_WEEKS });
  const ticks = niceTicks(Math.max(0, ...weeks.map((w) => w.count)));
  const ceiling = ticks[ticks.length - 1]!;
  const perWeek = weeks.length ? (t.applied / weeks.length).toFixed(1).replace(/\.0$/, "") : "0";
  const days = (n: number | null) => (n === null ? "Not yet" : plural(n, "day"));

  const tiles = [
    { name: "Applied", value: t.applied, sub: range === "all" ? "all time" : `last ${range} days`, tone: LEVEL_TONE[0] },
    { name: "Shortlisted", value: t.shortlisted, sub: `${pct(t.shortlisted, t.applied)}% of applied`, tone: LEVEL_TONE[1] },
    { name: "Interviewed", value: t.interviewed, sub: `${pct(t.interviewed, t.applied)}% of applied`, tone: LEVEL_TONE[2] },
    { name: "Offers", value: t.offers, sub: `${plural(t.finalRound, "final round")} reached`, tone: LEVEL_TONE[4] },
    { name: "Rejected", value: t.rejected, sub: `${pct(t.rejected, t.applied)}% of applied`, tone: "var(--stage-closed)" },
    { name: "Still waiting", value: t.waiting, sub: t.noReply ? `${t.noReply} more with no reply` : "none gone quiet", tone: null },
  ];

  return (
    <>
      {filters}
      <p className={styles.lead}>{lead}</p>

      <section className={styles.totals} aria-label="Totals">
        {tiles.map((x) => (
          <div key={x.name} className={styles.total}>
            <span>
              <span className={styles.dot} data-hollow={x.tone ? undefined : ""} style={x.tone ? ({ "--tone": x.tone } as React.CSSProperties) : undefined} />
              {x.name}
            </span>
            <b>{x.value}</b>
            <span>{x.sub}</span>
          </div>
        ))}
      </section>

      <section className={ui.panel} aria-labelledby="flow-title">
        <div className={styles.head}>
          <div>
            <h2 id="flow-title">Where your applications went</h2>
            <p className={ui.sub}>Each band is a set of applications. Choose one to see which.</p>
          </div>
        </div>
        <ul className={styles.legend} aria-label="Colours">
          {LEVEL_NAME.map((n, i) => (
            <li key={n}>
              <span className={styles.swatch} style={{ "--tone": LEVEL_TONE[i] } as React.CSSProperties} />
              {n}
            </li>
          ))}
          {(Object.keys(END_NAME) as (keyof typeof END_NAME)[]).map((k) => (
            <li key={k}>
              <span className={styles.swatch} data-hollow={END_TONE[k] ? undefined : ""} style={END_TONE[k] ? ({ "--tone": END_TONE[k] } as React.CSSProperties) : undefined} />
              {k === "noReply" && noReplyDays ? `No reply in ${noReplyDays} days` : END_NAME[k]}
            </li>
          ))}
        </ul>
        <FlowChart width={FRAME.width} height={Math.ceil(layout.height) + 12} nodeWidth={FRAME.nodeWidth} bands={chartBands} nodes={chartNodes} labels={chartLabels} summary={summary} />
        {flow.unknownStops > 0 && (
          <p className={styles.note}>
            {plural(flow.unknownStops, "application")} closed before stage history began, so where {flow.unknownStops === 1 ? "it" : "they"} stopped is not recorded. {flow.unknownStops === 1 ? "It is" : "They are"} shown at the last stage the history saw.
          </p>
        )}
      </section>

      <div className={styles.twoUp}>
        <section className={ui.panel} aria-labelledby="steps-title">
          <div>
            <h2 id="steps-title">Stage by stage</h2>
            <p className={ui.sub}>How many moved on from each stage.</p>
          </div>
          <ol className={styles.steps}>
            {steps.map((s) => (
              <li key={s.l}>
                <div className={styles.stepHead}>
                  <span>
                    {LEVEL_NAME[s.l]} → {LEVEL_NAME[s.l + 1]}
                  </span>
                  <span>
                    <b>{pct(s.next, s.of)}%</b>{" "}
                    <span>
                      {s.next} of {s.of}
                    </span>
                  </span>
                </div>
                <div className={styles.bar} style={{ "--tone": LEVEL_TONE[s.l + 1] } as React.CSSProperties}>
                  <span style={{ width: `${pct(s.next, s.of)}%` }} />
                </div>
                {(s.ends.length > 0 || s === drop) && (
                  <span className={styles.stepNote} data-drop={s === drop ? "" : undefined}>
                    {s === drop ? "Biggest drop-off. " : ""}
                    {s.ends.join(" · ")}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>

        <section className={ui.panel} aria-labelledby="weeks-title">
          <div>
            <h2 id="weeks-title">Applications sent, by week</h2>
            <p className={ui.sub}>{perWeek} a week on average.</p>
          </div>
          <div className={styles.weekChart}>
            <div className={styles.yAxis} aria-hidden="true">
              {ticks.map((v) => (
                <span key={v} style={{ bottom: `${(v / ceiling) * 100}%` }}>
                  {v}
                </span>
              ))}
            </div>
            <div className={styles.weeks} role="img" aria-label={weeks.map((w) => `Week of ${shortDate(w.week)}: ${w.count}`).join("; ")}>
              {ticks.slice(1).map((v) => (
                <i key={v} className={styles.gridline} style={{ bottom: `${(v / ceiling) * 100}%` }} aria-hidden="true" />
              ))}
              {weeks.map((w, i) => (
                <div key={w.week} className={styles.week} data-now={i === weeks.length - 1 ? "" : undefined} title={`Week of ${shortDate(w.week)}: ${plural(w.count, "application")}`}>
                  <span style={{ height: `${(w.count / ceiling) * 100}%` }} />
                </div>
              ))}
            </div>
            {weeks.length > 0 && (
              <div className={styles.weekAxis} aria-hidden="true">
                <span>{shortDate(weeks[0]!.week)}</span>
                <span>This week</span>
              </div>
            )}
          </div>
          <dl className={styles.timing}>
            <div>
              <dt>First reply</dt>
              <dd>{days(flow.timing.firstReply)}</dd>
            </div>
            <div>
              <dt>To first interview</dt>
              <dd>{days(flow.timing.firstInterview)}</dd>
            </div>
            <div>
              <dt>To offer</dt>
              <dd>{days(flow.timing.offer)}</dd>
            </div>
          </dl>
          <p className={styles.note}>Medians from the day you applied, counted from moves recorded since stage history began.</p>
        </section>
      </div>

      <section className={ui.panel} aria-labelledby="channels-title">
        <div>
          <h2 id="channels-title">What got a reply</h2>
          <p className={ui.sub}>Shortlist rate by how you applied. A referral is an application with a referral contact; the rest go by where the apply link points.</p>
        </div>
        <div className={styles.table}>
          <table>
            <thead>
              <tr>
                <th scope="col">How you applied</th>
                <th scope="col">Applied</th>
                <th scope="col">Shortlisted</th>
                <th scope="col">Interviewed</th>
                <th scope="col">Shortlist rate</th>
              </tr>
            </thead>
            <tbody>
              {flow.channels.map((c) => (
                <tr key={c.channel}>
                  <td>{CHANNEL_NAME[c.channel]}</td>
                  <td>{c.applied}</td>
                  <td>{c.shortlisted}</td>
                  <td>{c.interviewed}</td>
                  <td>
                    <div className={styles.rate}>
                      <div className={styles.bar}>
                        <span style={{ width: `${pct(c.shortlisted, c.applied)}%` }} />
                      </div>
                      <span>{pct(c.shortlisted, c.applied)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
