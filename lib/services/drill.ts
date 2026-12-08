import { GATEWAY_PREMIUM_MODEL } from "../adapters/vercel-gateway";
import { parseJsonLoose } from "../adapters/llm-http";
import { buildCheckPrompt, MAX_TRANSCRIPT_CHARS, parseCheck } from "../drill/check";
import { buildLesson, type DrillQuestion, type Lesson } from "../drill/plan";
import { myDrillQuestions, roleDrillQuestions } from "../drill/pool";
import { stageProgress, streak, week, xpFor, type DrillAttempt, type StageProgress } from "../drill/progress";
import { buildReviewPrompt, parseReview, reviewNumbers, rulesReview, type StageReview } from "../drill/review";
import { DRILL_STAGES, STAGES, type DrillStage } from "../drill/stages";
import { findTrackStarter, isDrillTrack, TRACKS, type DrillTrack } from "../drill/tracks";
import { fillerReport } from "../interview/voice";
import { listApplications } from "../repos/applications";
import { listCustomQuestions } from "../repos/custom-questions";
import { getStageReview, listDrillAttempts, listStageReviews, putStageReview, saveDrillAttempt } from "../repos/drill";
import { listModelAnswers } from "../repos/model-answers";
import { listRoleQuestions } from "../repos/role-questions";
import { logTokens } from "../repos/token-ledger";
import { estimateTokens } from "../token-meter";
import { aiReady, aiWrite, type AiCaller } from "./ai-write";

type Env = Record<string, string | undefined>;

export interface DrillApplication {
  id: string;
  company: string;
  role: string;
  questionCount: number;
}

export interface LoadDrillOptions {
  track?: DrillTrack;
  applicationId?: string | null;
}

/** Everything the drill page needs, loaded in one go. */
export interface DrillState {
  day: string;
  track: DrillTrack;
  applicationId: string | null;
  applications: DrillApplication[];
  lesson: Lesson;
  attempts: DrillAttempt[];
  reviews: StageReview[];
  progress: StageProgress[];
  streak: { days: number; doneToday: boolean };
  week: { day: string; xp: number }[];
  /** True when any stage still uses starter questions. */
  usingStarters: boolean;
  aiReady: boolean;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The user's day comes from their browser (a lesson follows their clock, not the server's),
 * but it must be within a day of the server's date: a client cannot backfill a streak.
 */
export function acceptDay(day: unknown, now = new Date()): string | null {
  if (typeof day !== "string" || !DAY.test(day)) return null;
  const t = Date.parse(`${day}T12:00:00Z`);
  return Number.isFinite(t) && Math.abs(t - now.getTime()) <= 36 * 3600 * 1000 ? day : null;
}

async function pool(w: AiCaller, applicationId?: string | null): Promise<{ mine: DrillQuestion[]; roleQs: DrillQuestion[]; allRoleQs: DrillQuestion[] }> {
  const [custom, models, storedRole] = await Promise.all([
    listCustomQuestions(w.db, w.userId),
    listModelAnswers(w.db, w.userId),
    listRoleQuestions(w.db, w.userId),
  ]);
  const mine = myDrillQuestions(custom, models);
  const mapRole = (rows: typeof storedRole) =>
    roleDrillQuestions(
      rows.map((r) => ({ id: r.id, text: r.text, group: r.competency || r.round })),
      models,
    );
  const scopedRows = applicationId ? storedRole.filter((r) => r.applicationId === applicationId) : [];
  return {
    mine,
    roleQs: mapRole(scopedRows),
    allRoleQs: mapRole(storedRole),
  };
}

export async function loadDrill(w: AiCaller, day: string, options: LoadDrillOptions = {}): Promise<DrillState> {
  const track: DrillTrack = isDrillTrack(options.track) ? options.track : "general";
  const [apps, storedRole, attempts, reviews, custom, models] = await Promise.all([
    listApplications(w.db, w.userId),
    listRoleQuestions(w.db, w.userId),
    listDrillAttempts(w.db, w.userId),
    listStageReviews(w.db, w.userId, day),
    listCustomQuestions(w.db, w.userId),
    listModelAnswers(w.db, w.userId),
  ]);

  const liveApps = apps.filter((a) => a.closedReason === null);
  const applications: DrillApplication[] = liveApps.map((a) => ({
    id: a.id,
    company: a.company,
    role: a.role,
    questionCount: storedRole.filter((r) => r.applicationId === a.id).length,
  }));

  const activeAppId = options.applicationId && liveApps.some((a) => a.id === options.applicationId) ? options.applicationId : null;
  const mine = myDrillQuestions(custom, models);
  const scopedRoleQs = activeAppId
    ? roleDrillQuestions(
        storedRole.filter((r) => r.applicationId === activeAppId).map((r) => ({ id: r.id, text: r.text, group: r.competency || r.round })),
        models,
      )
    : [];

  // When scoped to an application, its prepared role questions take priority for the stages they cover,
  // complemented by the user's own drill-tagged questions and the selected track's starters.
  const personal = activeAppId ? [...scopedRoleQs, ...mine] : mine;
  const starters = TRACKS[track].starters;
  const lesson = buildLesson(personal, starters, attempts, day);
  const poolIds = Object.fromEntries(
    DRILL_STAGES.map((s) => [s, (personal.some((q) => q.stage === s) ? personal : starters).filter((q) => q.stage === s).map((q) => q.id)]),
  ) as Record<DrillStage, string[]>;

  return {
    day,
    track,
    applicationId: activeAppId,
    applications,
    lesson,
    attempts,
    reviews,
    progress: stageProgress(attempts, poolIds),
    streak: streak(attempts, day),
    week: week(attempts, day),
    usingStarters: DRILL_STAGES.some((s) => !personal.some((q) => q.stage === s)),
    aiReady: aiReady(w),
  };
}

export interface CheckRequest {
  day: string;
  questionId: string;
  transcript: string;
  seconds: number | null;
  track?: DrillTrack;
  applicationId?: string | null;
}

export type CheckOutcome = { attempt: DrillAttempt; progressNote: string } | { error: string };

/** Check one spoken answer: rules count time and fillers, one model call judges the structure. */
export async function checkDrillAnswer(w: AiCaller, req: CheckRequest, env: Env): Promise<CheckOutcome> {
  const transcript = req.transcript.trim().replace(/\s+/g, " ").slice(0, MAX_TRANSCRIPT_CHARS);
  if (transcript.split(" ").length < 2) return { error: "Say a little more, then check." };
  if (!aiReady(w)) return { error: "No AI provider is set up, so answers can't be checked." };
  const track: DrillTrack = isDrillTrack(req.track) ? req.track : "general";
  const [{ mine, allRoleQs }, all] = await Promise.all([pool(w, req.applicationId), listDrillAttempts(w.db, w.userId)]);
  const today = all.filter((a) => a.day === req.day && a.questionId === req.questionId);
  // A question answered earlier today can be retried even if it has since left the pool.
  const earlier = today[0];
  const question: DrillQuestion | undefined =
    [...mine, ...allRoleQs].find((q) => q.id === req.questionId) ??
    findTrackStarter(req.questionId) ??
    (earlier ? { id: earlier.questionId, stage: earlier.stage, text: earlier.question, modelAnswer: null, source: "mine" } : undefined);
  if (!question) return { error: "That question is no longer in your drill." };
  const seconds = req.seconds === null ? null : Math.max(0, Math.min(3600, Math.round(req.seconds)));

  const prev = today[today.length - 1] ?? null;
  const fillers = fillerReport(transcript).total;
  const prompt = buildCheckPrompt({
    stage: question.stage,
    question: question.text,
    transcript,
    seconds,
    fillers,
    modelAnswer: question.modelAnswer,
    previous: prev ? { transcript: prev.transcript, fix: prev.fix, score: prev.score } : null,
    track,
  });
  const model = env.AI_GATEWAY_PREMIUM_MODEL ?? GATEWAY_PREMIUM_MODEL;
  let result;
  try {
    const out = await aiWrite(w, "drill-check", { model, prompt, json: true, maxOutputTokens: 900 }, { checkKeys: STAGES[question.stage].checks, redo: prev !== null });
    result = parseCheck(parseJsonLoose(out), question.stage, transcript);
    if (!w.cannedAi)
      await logTokens(w.db, w.userId, { date: req.day, module: "drill-check", model, tokensIn: estimateTokens(prompt), tokensOut: estimateTokens(out) }).catch(() => undefined);
  } catch (e) {
    return { error: e instanceof Error && e.name === "AiCallLimitError" ? "You've reached the AI limit for now. Try again later." : "Couldn't check that answer. Try again." };
  }
  const attempt = await saveDrillAttempt(
    w.db,
    w.userId,
    {
      day: req.day,
      stage: question.stage,
      questionId: question.id,
      question: question.text,
      attempt: today.length + 1,
      transcript,
      seconds,
      words: transcript.split(" ").length,
      fillers,
      checks: result.checks,
      score: result.score,
      fix: result.fix,
      rewrite: result.rewrite,
      progress: result.progress,
      xp: xpFor(result.score, prev?.score ?? null),
      model: w.cannedAi ? "demo" : model,
    },
    new Date().toISOString(),
  );
  return { attempt, progressNote: result.progress };
}

/** The feedback for a finished stage: rules always, plus one model call for the words. Saved, so it is asked once. */
export async function reviewDrillStage(w: AiCaller, day: string, stage: DrillStage, env: Env): Promise<StageReview | { error: string }> {
  const saved = await getStageReview(w.db, w.userId, day, stage);
  if (saved) return saved;
  const attempts = (await listDrillAttempts(w.db, w.userId)).filter((a) => a.day === day && a.stage === stage);
  if (!attempts.length) return { error: "Answer this stage's questions first." };
  const next = DRILL_STAGES[DRILL_STAGES.indexOf(stage) + 1] ?? null;
  let review: StageReview;
  if (aiReady(w)) {
    const model = env.AI_GATEWAY_PREMIUM_MODEL ?? GATEWAY_PREMIUM_MODEL;
    const prompt = buildReviewPrompt(stage, attempts, next);
    try {
      const out = await aiWrite(w, "drill-review", { model, prompt, json: true, maxOutputTokens: 500 });
      review = parseReview(parseJsonLoose(out), stage, reviewNumbers(attempts));
      if (!w.cannedAi)
        await logTokens(w.db, w.userId, { date: day, module: "drill-review", model, tokensIn: estimateTokens(prompt), tokensOut: estimateTokens(out) }).catch(() => undefined);
    } catch {
      review = rulesReview(stage, attempts);
    }
  } else review = rulesReview(stage, attempts);
  await putStageReview(w.db, w.userId, day, review, new Date().toISOString());
  return review;
}
