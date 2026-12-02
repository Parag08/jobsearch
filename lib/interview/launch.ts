import { TONES, MIN_FOLLOW_UPS, MAX_FOLLOW_UPS, type Tone } from "./mock";
import { companySlug } from "./company-questions";

export type PracticeContext = { kind: "full"; applicationId: string | null } | { kind: "question"; questionId: string; applicationId: string | null };
export interface PausedPractice { id: string; context: PracticeContext; label: string; updatedAt: string }
export const PREFERENCES_KEY = "jobsearch.mock-interview";
export const lastPracticeKey = (userId: string) => `jobsearch.interview:last:${userId}`;

/** Quick practice must not depend on the full-interview feature's configuration. */
export function canLaunchPractice(context: PracticeContext, available: { full: boolean; applications: string[]; questions: string[]; questionApplications?: Record<string, string[]> }): boolean {
  if (context.applicationId !== null && !available.applications.includes(context.applicationId)) return false;
  if (context.kind === "question") {
    const applications = available.questionApplications?.[context.questionId];
    if (applications && (context.applicationId === null || !applications.includes(context.applicationId))) return false;
  }
  return context.kind === "full" ? available.full : available.questions.includes(context.questionId);
}

/** A shared template cannot silently choose between two jobs at the same company. */
export function companyPracticeApplication(company: string, applications: { id: string; company: string }[], requested?: string): string | null {
  const matching = applications.filter((app) => companySlug(app.company) === companySlug(company));
  if (requested) return matching.find((app) => app.id === requested)?.id ?? null;
  return matching.length === 1 ? matching[0].id : null;
}

/** A remembered choice is a convenience, never authority to use a removed question or job. */
export function readLastPractice(raw: string | null, available: { applications: string[]; questions: string[] }): PracticeContext {
  const general: PracticeContext = { kind: "full", applicationId: null };
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    if (!value || typeof value !== "object") return general;
    const v = value as Record<string, unknown>;
    if (v.applicationId !== null && (typeof v.applicationId !== "string" || !available.applications.includes(v.applicationId))) return general;
    if (v.kind === "full") return { kind: "full", applicationId: v.applicationId as string | null };
    if (v.kind === "question" && typeof v.questionId === "string" && available.questions.includes(v.questionId)) return { kind: "question", questionId: v.questionId, applicationId: v.applicationId as string | null };
  } catch { /* Invalid or unavailable storage falls back to general practice. */ }
  return general;
}

/** Launch mode is explicit: starting fresh must never accidentally resume the card's old ID. */
export function launchHref(context: PracticeContext, mode: "start" | "resume" = "start", sessionId?: string): string {
  const query = new URLSearchParams();
  if (context.kind === "question") query.set("q", context.questionId);
  if (context.applicationId) query.set("application", context.applicationId);
  query.set(context.kind === "full" ? "full" : "mock", "1");
  query.set("launch", mode);
  if (mode === "resume" && sessionId) query.set("session", sessionId);
  return `/app/interview?${query}`;
}

export interface InterviewPreferences { input: "type" | "voice"; tone: Tone; voice: boolean; handsFree: boolean; lang: string; maxFollowUps: number }
export function interviewPreferences(value: unknown): InterviewPreferences {
  const v = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    input: v.input === "voice" ? "voice" : "type",
    tone: TONES.includes(v.tone as Tone) ? v.tone as Tone : "neutral",
    voice: typeof v.voice === "boolean" ? v.voice : false,
    handsFree: typeof v.handsFree === "boolean" ? v.handsFree : true,
    lang: typeof v.lang === "string" && /^[a-z]{2}-[A-Z]{2}$/.test(v.lang) ? v.lang : "en-US",
    maxFollowUps: typeof v.maxFollowUps === "number" && Number.isInteger(v.maxFollowUps) && v.maxFollowUps >= MIN_FOLLOW_UPS && v.maxFollowUps <= MAX_FOLLOW_UPS ? v.maxFollowUps : 3,
  };
}
