import { followupsDue } from "../outreach";
import { staleApplications } from "../pipeline";
import type { DbClient } from "../repos/db";
import { listApplications } from "../repos/applications";
import { saveBrief } from "../repos/briefs";
import { listContacts } from "../repos/contacts";
import { listSourcedJobs } from "../repos/sourced-jobs";
import { getSourcingTriage } from "../repos/sourcing";
import type { Brief, BriefItem } from "../repos/rows";

export interface DailyBriefDeps {
  db: DbClient;
}

/** How many fresh sourced jobs make the brief. */
const TOP_SOURCED = 3;

/**
 * Daily brief (behind GET /api/brief): due follow-ups, stale applications,
 * and the top new sourced jobs - composed WITHOUT an LLM and persisted one
 * per (user, date), so regenerating overwrites.
 */
export async function generateBrief(deps: DailyBriefDeps, userId: string, today: string): Promise<Brief> {
  return saveBrief(deps.db, userId, await composeBrief(deps, userId, today));
}

/** Today's brief from the app's data, without saving it (the MCP get_brief tool reads this). */
export async function composeBrief({ db }: DailyBriefDeps, userId: string, today: string): Promise<Brief> {
  const [contacts, applications, fresh, triage] = await Promise.all([
    listContacts(db, userId),
    listApplications(db, userId),
    listSourcedJobs(db, userId, "new"),
    getSourcingTriage(db, userId),
  ]);
  // A role set aside or dismissed in Today keeps status "new"; it is not one to review again.
  const sourced = fresh.filter((j) => (triage.decisions[j.id] ?? "available") === "available");

  const items: BriefItem[] = [
    ...followupsDue(contacts, today).map((c) => ({
      title: `Follow up with ${c.name}`,
      why: `follow-up due ${c.nextFollowup} (${c.warmth}${c.company ? `, ${c.company}` : ""})`,
      url: null,
      page: "network" as const,
    })),
    ...staleApplications(applications, today).map((a) => ({
      title: `Nudge ${a.company} - ${a.role}`,
      why: `applied ${a.appliedAt}, no response yet`,
      url: null,
      page: "pipeline" as const,
    })),
    ...sourced.slice(0, TOP_SOURCED).map((j) => ({
      title: `Review sourced: ${j.title} @ ${j.company}`,
      why: `score ${j.score ?? "unscored"} from ${j.source}`,
      url: j.url,
      page: "roles" as const,
    })),
  ];

  return { date: today, items };
}

const PAGE_HREF = { network: "/app/network", pipeline: "/app", roles: "/app/watchlist" } as const;

/** The in-app page for a brief item, or null when it has none (a brief saved before `page`). */
export function briefHref(item: BriefItem): string | null {
  return item.page ? PAGE_HREF[item.page] ?? null : null;
}
