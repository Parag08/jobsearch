import { TARGET_POINTS } from "../onboarding/readiness";

/** What a workspace needs before the loop runs (ONBOARDING.md §3.7): rules only, from counts the app already has. */
export interface SetupInput {
  roles: number;
  points: number;
  targetTitles: number;
  assistantKeys: number;
  /** A key has been used at least once. */
  assistantUsed: boolean;
  applications: number;
  contacts: number;
}

export interface SetupStep {
  key: "experience" | "points" | "targets" | "assistant" | "application" | "contact";
  text: string;
  href: string;
  done: boolean;
}

export interface SetupChecklist {
  steps: SetupStep[];
  done: number;
  complete: boolean;
}

export function setupChecklist(i: SetupInput): SetupChecklist {
  const steps: SetupStep[] = [
    { key: "experience", text: "Add your experience from your CV", href: "/app/bank", done: i.roles > 0 },
    {
      key: "points",
      text: i.points >= TARGET_POINTS || i.points === 0 ? `Have ${TARGET_POINTS} points to build a CV from` : `Have ${TARGET_POINTS} points to build a CV from (${i.points} of ${TARGET_POINTS})`,
      href: "/app/bank",
      done: i.points >= TARGET_POINTS,
    },
    { key: "targets", text: "Say which roles to look for", href: "/app/settings", done: i.targetTitles > 0 },
    {
      key: "assistant",
      text: i.assistantKeys > 0 && !i.assistantUsed ? "Connect your AI assistant (a key exists but has not connected yet)" : "Connect your AI assistant",
      href: "/app/settings",
      done: i.assistantUsed,
    },
    { key: "application", text: "Track your first job", href: "/app", done: i.applications > 0 },
    { key: "contact", text: "Add one person to your network", href: "/app/network", done: i.contacts > 0 },
  ];
  const done = steps.filter((s) => s.done).length;
  return { steps, done, complete: done === steps.length };
}
