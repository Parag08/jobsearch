"use server";

import { redirect } from "next/navigation";
import { getWorkspace } from "@/lib/db";
import { isDrillStage } from "@/lib/drill/stages";
import { isDrillTrack } from "@/lib/drill/tracks";
import type { StageReview } from "@/lib/drill/review";
import { acceptDay, checkDrillAnswer, loadDrill, reviewDrillStage, type CheckOutcome, type DrillState } from "@/lib/services/drill";
import { envFor } from "@/lib/services/settings";

/** The daily drill's server side (docs/DRILL.md). The browser sends its own day; acceptDay bounds it. */

async function ws() {
  const w = await getWorkspace();
  if (!w) redirect("/signin");
  return w;
}

export async function loadDrillAction(day: string, options?: { track?: string; applicationId?: string | null }): Promise<DrillState | { error: string }> {
  const w = await ws();
  const d = acceptDay(day);
  if (!d) return { error: "Your device's date looks wrong. Check it and reload." };
  const track = isDrillTrack(options?.track) ? options.track : "general";
  const applicationId = typeof options?.applicationId === "string" && options.applicationId.trim() ? options.applicationId : null;
  return loadDrill(w, d, { track, applicationId });
}

export async function checkDrillAction(input: {
  day: string;
  questionId: string;
  transcript: string;
  seconds: number | null;
  track?: string;
  applicationId?: string | null;
}): Promise<CheckOutcome> {
  const w = await ws();
  const day = acceptDay(input.day);
  if (!day) return { error: "Your device's date looks wrong. Check it and reload." };
  if (typeof input.transcript !== "string" || typeof input.questionId !== "string") return { error: "Nothing to check." };
  const seconds = typeof input.seconds === "number" && Number.isFinite(input.seconds) ? input.seconds : null;
  const track = isDrillTrack(input.track) ? input.track : "general";
  const applicationId = typeof input.applicationId === "string" && input.applicationId.trim() ? input.applicationId : null;
  return checkDrillAnswer(w, { day, questionId: input.questionId, transcript: input.transcript, seconds, track, applicationId }, await envFor(w.db, w.userId));
}

export async function reviewStageAction(day: string, stage: string): Promise<StageReview | { error: string }> {
  const w = await ws();
  const d = acceptDay(day);
  if (!d || !isDrillStage(stage)) return { error: "Unknown stage." };
  return reviewDrillStage(w, d, stage, await envFor(w.db, w.userId));
}
