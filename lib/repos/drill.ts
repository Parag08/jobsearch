import type { DrillAttempt } from "../drill/progress";
import type { StageReview } from "../drill/review";
import { CHECK_KEYS, isDrillStage, type CheckKey, type DrillStage } from "../drill/stages";
import { manyByPage, one, oneOrNull, RepoError, type DbClient } from "./db";
import type { InterviewDrillAttemptRow } from "./rows";

/** The daily drill (migration 0032): checked answers and stage reviews, owner-only. */
const ATTEMPTS = "interview_drill_attempts";
const REVIEWS = "interview_drill_reviews";

const toChecks = (v: unknown): DrillAttempt["checks"] =>
  (Array.isArray(v) ? v : []).flatMap((c) =>
    c && typeof c === "object" && (CHECK_KEYS as readonly string[]).includes((c as { key?: string }).key ?? "")
      ? [{ key: (c as { key: CheckKey }).key, pass: (c as { pass?: unknown }).pass === true, note: String((c as { note?: unknown }).note ?? "") }]
      : [],
  );

const toAttempt = (r: InterviewDrillAttemptRow): DrillAttempt | null =>
  isDrillStage(r.stage)
    ? {
        id: r.id,
        day: String(r.day).slice(0, 10),
        stage: r.stage,
        questionId: r.question_id,
        question: r.question,
        attempt: r.attempt,
        transcript: r.transcript,
        seconds: r.seconds ?? null,
        words: r.words ?? 0,
        fillers: r.fillers ?? 0,
        checks: toChecks(r.checks),
        score: r.score,
        fix: r.fix ?? "",
        rewrite: r.rewrite ?? null,
        xp: r.xp ?? 0,
        createdAt: r.created_at ?? "",
      }
    : null;

export type NewDrillAttempt = Omit<DrillAttempt, "id" | "createdAt"> & { progress: string; model: string };

export async function saveDrillAttempt(db: DbClient, userId: string, a: NewDrillAttempt, nowIso: string): Promise<DrillAttempt> {
  const row = await one(
    db
      .from(ATTEMPTS)
      .insert({
        user_id: userId,
        day: a.day,
        stage: a.stage,
        question_id: a.questionId,
        question: a.question,
        attempt: a.attempt,
        transcript: a.transcript,
        seconds: a.seconds,
        words: a.words,
        fillers: a.fillers,
        checks: a.checks,
        score: a.score,
        fix: a.fix,
        rewrite: a.rewrite,
        progress: a.progress,
        xp: a.xp,
        model: a.model,
        created_at: nowIso,
      })
      .select()
      .single(),
    ATTEMPTS,
    "save",
  );
  const out = toAttempt(row);
  if (!out) throw new RepoError(ATTEMPTS, "save", "stored an unknown stage");
  return out;
}

/** Every drill answer, oldest first: levels are all-time XP. A year of daily lessons is ~4,000 short rows. */
export async function listDrillAttempts(db: DbClient, userId: string): Promise<DrillAttempt[]> {
  const rows = await manyByPage(
    db.from(ATTEMPTS).select().eq("user_id", userId).order("created_at", { ascending: true }).order("id"),
    ATTEMPTS,
    "list",
  );
  return rows.flatMap((r) => toAttempt(r) ?? []);
}

export async function getStageReview(db: DbClient, userId: string, day: string, stage: DrillStage): Promise<StageReview | null> {
  const row = await oneOrNull(db.from(REVIEWS).select().eq("user_id", userId).eq("day", day).eq("stage", stage).maybeSingle(), REVIEWS, "get");
  return row ? (row.review as StageReview) : null;
}

export async function listStageReviews(db: DbClient, userId: string, day: string): Promise<StageReview[]> {
  const rows = await manyByPage(db.from(REVIEWS).select().eq("user_id", userId).eq("day", day).order("created_at", { ascending: true }).order("id"), REVIEWS, "list");
  return rows.map((r) => r.review as StageReview);
}

export async function putStageReview(db: DbClient, userId: string, day: string, review: StageReview, nowIso: string): Promise<void> {
  const { error } = await db
    .from(REVIEWS)
    .upsert({ user_id: userId, day, stage: review.stage, review, created_at: nowIso }, { onConflict: "user_id,day,stage" });
  if (error) throw new RepoError(REVIEWS, "put", error.message);
}
