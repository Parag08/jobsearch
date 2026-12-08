"use server";

import { redirect } from "next/navigation";
import { getWorkspace } from "@/lib/db";
import { isDrillStage } from "@/lib/drill/stages";
import type { StageReview } from "@/lib/drill/review";
import { acceptDay, checkDrillAnswer, loadDrill, reviewDrillStage, type CheckOutcome, type DrillState } from "@/lib/services/drill";
import { envFor } from "@/lib/services/settings";

/** The daily drill's server side (docs/DRILL.md). The browser sends its own day; acceptDay bounds it. */

async function ws() {
  const w = await getWorkspace();
  if (!w) redirect("/signin");
  return w;
}

export async function loadDrillAction(day: string): Promise<DrillState | { error: string }> {
  const w = await ws();
  const d = acceptDay(day);
  if (!d) return { error: "Your device's date looks wrong. Check it and reload." };
  return loadDrill(w, d);
}

export async function checkDrillAction(input: { day: string; questionId: string; transcript: string; seconds: number | null }): Promise<CheckOutcome> {
  const w = await ws();
  const day = acceptDay(input.day);
  if (!day) return { error: "Your device's date looks wrong. Check it and reload." };
  if (typeof input.transcript !== "string" || typeof input.questionId !== "string") return { error: "Nothing to check." };
  const seconds = typeof input.seconds === "number" && Number.isFinite(input.seconds) ? input.seconds : null;
  return checkDrillAnswer(w, { day, questionId: input.questionId, transcript: input.transcript, seconds }, await envFor(w.db, w.userId));
}

export async function reviewStageAction(day: string, stage: string): Promise<StageReview | { error: string }> {
  const w = await ws();
  const d = acceptDay(day);
  if (!d || !isDrillStage(stage)) return { error: "Unknown stage." };
  return reviewDrillStage(w, d, stage, await envFor(w.db, w.userId));
}
