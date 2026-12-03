import Link from "next/link";
import { envFor } from "@/lib/services/settings";
import { redirect } from "next/navigation";
import { getWorkspace } from "@/lib/db";
import { listContacts, listInteractionDates } from "@/lib/repos/contacts";
import { listAttempts } from "@/lib/repos/answers";
import { listCaseSessions } from "@/lib/repos/case-sessions";
import { loadDailySourcing } from "@/lib/services/daily-sourcing";
import { listProjects } from "@/lib/repos/projects";
import { staleApplications } from "@/lib/pipeline";
import { followupsDue } from "@/lib/outreach";
import { momentum, type Activity, type NextStep, type GoalKey } from "@/lib/home/momentum";
import { homeGoalsFromEnv } from "@/lib/home/settings";
import { getProfile } from "@/lib/repos/profiles";
import { roleFamilies, roleInsights } from "@/lib/insights/role-insights";
import { STATUS_LABEL, STATUS_TONE } from "@/lib/insights/display";
import { attemptSeconds, caseSeconds } from "@/lib/home/practice-time";
import { familyLabel, toneFor } from "@/lib/pipeline-display";
import { listStageEvents } from "@/lib/repos/stage-events";
import { noReplyDaysFromEnv } from "@/lib/analytics/settings";
import { briefHref, composeBrief } from "@/lib/services/daily-brief";
import { setupChecklist } from "@/lib/home/setup";
import { listApiTokens } from "@/lib/repos/api-tokens";
import { getSourcingRecipe } from "@/lib/repos/sourcing";
import ui from "../ui.module.css";
import { AnalyticsTab, RANGES, type Range } from "./analytics";

/**
 * The overview, opened from the JobSearch name in the menu bar (DESIGN.md section 5,
 * Overview). Three tabs: Progress (what you did - a streak, a total and a fortnight for each
 * of applying, reaching out and practising - plus the next step), Insights (what the
 * roles you collected ask for, and how well your experience covers it) and Analytics (where
 * your applications went: shortlisted, interviewed, rejected or still waiting, ./analytics.tsx). It counts what you
 * did, never what the market did to you; the button under the headline is the one action.
 */
export const dynamic = "force-dynamic";

/** Brief items listed on Progress; the rest are counted. */
const BRIEF_SHOWN = 8;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function stepCopy(n: NextStep, savedCompany: string | undefined): { text: string; href: string } {
  switch (n.kind) {
    case "follow-up":
      return { text: `Follow up with ${plural(n.count, "person", "people")}`, href: "/app/network" };
    case "chase":
      return { text: `Chase ${plural(n.count, "application")} with no reply`, href: "/app" };
    case "send":
      return {
        text: n.count === 1 ? `Send your saved application${savedCompany ? ` to ${savedCompany}` : ""}` : `Send one of your ${n.count} saved applications${savedCompany ? `, starting with ${savedCompany}` : ""}`,
        href: `/app/applications/${n.applicationId}`,
      };
    case "add":
      return { text: "Add your first job", href: "/app" };
    case "roles":
      return { text: `Review ${plural(n.count, "ranked role")} in Today`, href: "/app/watchlist" };
    default:
      return { text: "Practise one question out loud", href: "/app/interview" };
  }
}

const ACTIVITY: Record<GoalKey, { name: string; unit: (n: number) => string; tone: string }> = {
  apply: { name: "Jobs applied", unit: (n) => plural(n, "application"), tone: "var(--accent)" },
  reachOut: { name: "People reached", unit: (n) => plural(n, "conversation"), tone: "var(--stage-case)" },
  practise: { name: "Practice", unit: (n) => plural(n, "session"), tone: "var(--warm)" },
};

function duration(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** One activity: its streak, its last 14 days, its total and this week against the goal. */
function ActivityCard({ a, practiceSeconds }: { a: Activity; practiceSeconds: number }) {
  const meta = ACTIVITY[a.key];
  const active = a.days.filter((d) => d.count).length;
  return (
    <div className={ui.activity} style={{ "--tone": meta.tone } as React.CSSProperties}>
      <span className={ui.reportName}>{meta.name}</span>
      <b className={ui.activityStreak}>{a.streak ? `${plural(a.streak, "day")} streak` : "No streak yet"}</b>
      <div className={ui.days} role="img" aria-label={`${meta.name}: active on ${active} of the last 14 days`}>
        {a.days.map((d) => (
          <i key={d.date} data-on={d.count ? "" : undefined} title={`${d.date}: ${d.count}`} />
        ))}
      </div>
      <dl className={ui.activityStats}>
        <div>
          <dt>Total</dt>
          <dd>{a.key === "practise" ? duration(practiceSeconds) : a.total}</dd>
        </div>
        {a.key === "practise" && (
          <div>
            <dt>Sessions</dt>
            <dd>{a.total}</dd>
          </div>
        )}
        <div>
          <dt>This week</dt>
          <dd>
            {a.week}
            {a.goal !== undefined && <span> / {a.goal}</span>}
          </dd>
        </div>
      </dl>
    </div>
  );
}


type Tab = "progress" | "insights" | "analytics";

export default async function Overview({ searchParams }: { searchParams: Promise<{ tab?: string; range?: string; family?: string }> }) {
  const params = await searchParams;
  const tab: Tab = params.tab === "insights" || params.tab === "analytics" ? params.tab : "progress";
  const range: Range = RANGES.some((r) => r.id === params.range) ? (params.range as Range) : "all";
  const w = await getWorkspace();
  if (!w) redirect("/signin");
  const { db, userId } = w;
  const today = new Date().toISOString().slice(0, 10);

  const [{ apps, rankedRoles }, contacts, outreachDates, attempts, cases, projects, profile, env, stageEvents, brief, tokens, recipe] = await Promise.all([
    loadDailySourcing(db, userId),
    listContacts(db, userId),
    listInteractionDates(db, userId),
    listAttempts(db, userId),
    listCaseSessions(db, userId),
    listProjects(db, userId),
    getProfile(db, userId),
    envFor(db, userId),
    tab === "analytics" ? listStageEvents(db, userId) : Promise.resolve([]),
    tab === "progress" ? composeBrief({ db }, userId, today).catch(() => null) : Promise.resolve(null),
    tab === "progress" ? listApiTokens(db, userId).catch(() => []) : Promise.resolve([]),
    tab === "progress" ? getSourcingRecipe(db, userId).catch(() => null) : Promise.resolve(null),
  ]);
  const liveKeys = tokens.filter((t) => !t.revokedAt);
  const setup = setupChecklist({
    roles: projects.length,
    points: projects.reduce((n, p) => n + p.bullets.length, 0),
    targetTitles: recipe?.titles.length ?? 0,
    assistantKeys: liveKeys.length,
    assistantUsed: liveKeys.some((t) => t.lastUsedAt),
    applications: apps.length,
    contacts: contacts.length,
  });

  const m = momentum({
    today,
    applications: apps.map((a) => ({ id: a.id, company: a.company, stage: a.stage, savedAt: a.savedAt, appliedAt: a.appliedAt })),
    outreachDates,
    practice: [
      ...attempts.map((a) => ({ date: a.createdAt, seconds: attemptSeconds(a) })),
      ...cases.map((c) => ({ date: c.updatedAt, seconds: caseSeconds(c.turnTimes) })),
    ],
    openRoles: rankedRoles.length,
    followupsDue: followupsDue(contacts, today).length,
    stale: staleApplications(apps, today).length,
    goals: homeGoalsFromEnv(env),
  });

  const company = (id?: string) => apps.find((a) => a.id === id)?.company;
  const steps = m.next.map((n) => stepCopy(n, company(n.applicationId)));
  const primary = steps[0]!;

  const insights = tab === "insights" ? roleInsights(apps, projects, profile?.taxonomy ?? { tags: {} }) : null;
  const families = tab === "insights" ? roleFamilies(apps) : [];
  const tabHref = (t: Tab) => (t === "progress" ? "/app/home" : `/app/home?tab=${t}`);

  return (
    <>
      <section className={ui.homeHero} aria-labelledby="home-title">
        <h1 id="home-title">{primary.text}</h1>
        <div className={ui.homeHeroActions}>
          <Link href={primary.href} className={ui.btn} aria-label={"Open " + primary.text} data-primary="">
            Open
          </Link>
        </div>
      </section>

      <nav className={ui.tabs} aria-label="Overview">
        <Link href={tabHref("progress")} className={ui.tab} aria-current={tab === "progress" ? "page" : undefined} scroll={false}>
          Progress
        </Link>
        <Link href={tabHref("insights")} className={ui.tab} aria-current={tab === "insights" ? "page" : undefined} scroll={false}>
          Insights
        </Link>
        <Link href={tabHref("analytics")} className={ui.tab} aria-current={tab === "analytics" ? "page" : undefined} scroll={false}>
          Analytics
        </Link>
      </nav>

      {tab === "analytics" ? (
        <AnalyticsTab apps={apps} events={stageEvents} today={today} range={range} family={params.family} noReplyDays={noReplyDaysFromEnv(env)} />
      ) : tab === "progress" ? (
        <>
          <section className={ui.activities} aria-label="Your streaks">
            {m.activities.map((a) => (
              <ActivityCard key={a.key} a={a} practiceSeconds={m.practiceSeconds} />
            ))}
          </section>

          {!setup.complete && (
            <section className={ui.panel} aria-labelledby="setup-title">
              <h2 id="setup-title">Set up · {setup.done} of {setup.steps.length}</h2>
              <ul className={ui.rows}>
                {setup.steps.map((step) => (
                  <li key={step.key} className={ui.row}>
                    <p>
                      <span aria-hidden="true">{step.done ? "✓ " : "○ "}</span>
                      {step.done ? <span className={ui.sub} aria-label={`${step.text} (done)`}>{step.text}</span> : <Link href={step.href}>{step.text}</Link>}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {brief && brief.items.length > 0 && (
            <section className={ui.panel} aria-labelledby="brief-title">
              <h2 id="brief-title">Today&apos;s brief</h2>
              <ul className={ui.rows}>
                {brief.items.slice(0, BRIEF_SHOWN).map((item, i) => {
                  const href = briefHref(item);
                  return (
                    <li key={i} className={ui.row}>
                      <div>
                        <p>{href ? <Link href={href}>{item.title}</Link> : <b>{item.title}</b>}</p>
                        <span className={ui.sub}>{item.why}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {brief.items.length > BRIEF_SHOWN && <p className={ui.sub}>And {brief.items.length - BRIEF_SHOWN} more.</p>}
            </section>
          )}

          {steps.length > 1 && (
            <section className={ui.panel} aria-labelledby="next-title">
              <h2 id="next-title">After that</h2>
              <ol className={ui.nextSteps}>
                {steps.slice(1).map((s) => (
                  <li key={s.text}>
                    <Link href={s.href}>{s.text}</Link>
                  </li>
                ))}
              </ol>
            </section>
          )}

        </>
      ) : insights && insights.roles > 0 ? (
        <>
          <section className={ui.panel} aria-labelledby="searching-title">
            <h2 id="searching-title">What you are searching for</h2>
            <p className={ui.sub}>
              {plural(insights.roles, "role")} read so far
              {apps.length > insights.roles ? `, ${apps.length - insights.roles} not read yet` : ""}.
            </p>
            <div className={ui.chips}>
              {families.map((f) => (
                <span key={f.family} className={ui.tag} data-tone={toneFor(f.family)}>
                  {familyLabel(f.family)} · {f.roles}
                </span>
              ))}
            </div>
          </section>

          <section className={ui.panel} aria-labelledby="asks-title">
            <h2 id="asks-title">What those roles ask for</h2>
            <p className={ui.sub}>
              {plural(insights.requirements.filter((r) => r.status === "evidenced").length, "requirement")} on your CV,{" "}
              {insights.requirements.filter((r) => r.status === "unstated").length} you have done but not written down,{" "}
              {insights.requirements.filter((r) => r.status === "gap").length} not on record yet.
            </p>
            <ul className={ui.rows}>
              {insights.requirements.slice(0, 10).map((r) => (
                <li key={r.term} className={ui.row}>
                  <div>
                    <p>
                      <b>{familyLabel(r.term)}</b>
                    </p>
                    <span className={ui.sub}>
                      Asked by {r.roles} of {insights.roles} roles
                    </span>
                  </div>
                  <span className={ui.tag} data-tone={STATUS_TONE[r.status]}>
                    {STATUS_LABEL[r.status]}
                  </span>
                </li>
              ))}
            </ul>
            <p>
              <Link href="/app?view=insights">See every requirement and make a plan for the gaps</Link>
            </p>
          </section>
        </>
      ) : (
        <p className={ui.empty}>
          No roles read yet. Add a job to your pipeline and its requirements show up here. <Link href="/app">Add a job</Link>
        </p>
      )}
    </>
  );
}
