"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getWorkspace } from "@/lib/db";
import { deleteBullet, insertBullets, insertProject, listProjects, updateBullet } from "@/lib/repos/projects";
import { GATEWAY_SMALL_MODEL } from "@/lib/adapters/vercel-gateway";
import { buildCvIntakePrompt, CV_INTAKE, newRoles, parseConfirmedRoles, parseCvIntake, roleFromForm, type IntakeRole } from "@/lib/onboarding/cv-intake";
import { capStrength, needsMetric } from "@/lib/onboarding/intake-guard";
import { DEFAULT_STRENGTH } from "@/lib/onboarding/readiness";
import { logTokens } from "@/lib/repos/token-ledger";
import { AiCallLimitError, aiReady, aiWrite } from "@/lib/services/ai-write";
import { envFor } from "@/lib/services/settings";
import { estimateTokens } from "@/lib/token-meter";
import { oneOrNull } from "@/lib/repos/db";
import { parsePointForm } from "@/lib/bank/display";
import { deleteStory, draftStory, saveStory } from "@/lib/repos/stories";
import { parseStoryForm } from "@/lib/stories/form";

export interface PointState {
  error?: string;
  /** Bumped on every successful save, so the editor knows to close. */
  saved?: number;
}

async function ws() {
  const w = await getWorkspace();
  if (!w) redirect("/signin");
  return w;
}

/** A point feeds the CVs of every unsent application, so those pages refresh too. */
function refresh() {
  revalidatePath("/app/bank");
  revalidatePath("/app", "layout");
}

/** Save an edited point (field `id`) or add a new one to a role (field `projectId`). */
export async function savePointAction(_prev: PointState, f: FormData): Promise<PointState> {
  const { db, userId } = await ws();
  const parsed = parsePointForm(f);
  if (!parsed.ok) return { error: parsed.error };

  const id = String(f.get("id") ?? "");
  const projectId = String(f.get("projectId") ?? "");
  try {
    if (id) {
      await updateBullet(db, userId, id, parsed.value);
    } else {
      const role = await oneOrNull(db.from("projects").select().eq("user_id", userId).eq("id", projectId).maybeSingle(), "projects", "get");
      if (!role) return { error: "That role is no longer in your bank." };
      await insertBullets(db, userId, projectId, [parsed.value]);
    }
  } catch {
    return { error: "Couldn't save the point. Try again." };
  }
  refresh();
  return { saved: Date.now() };
}

export async function deletePointAction(_prev: PointState, f: FormData): Promise<PointState> {
  const { db, userId } = await ws();
  const id = String(f.get("id") ?? "");
  if (!id) return { error: "Nothing to delete." };
  try {
    await deleteBullet(db, userId, id);
  } catch {
    return { error: "Couldn't delete the point. Try again." };
  }
  refresh();
  return { saved: Date.now() };
}

/** Capture an interview story for a role, exactly as typed (stories are never generated). */
export async function saveStoryAction(_prev: PointState, f: FormData): Promise<PointState> {
  const { db, userId } = await ws();
  const parsed = parseStoryForm(f);
  if (!parsed.ok) return { error: parsed.error };
  const { projectId, bulletId } = parsed.value;
  try {
    const role = await oneOrNull(db.from("projects").select().eq("user_id", userId).eq("id", projectId).maybeSingle(), "projects", "get");
    if (!role) return { error: "That role is no longer in your bank." };
    if (bulletId) {
      const point = await oneOrNull(db.from("bullets").select().eq("user_id", userId).eq("id", bulletId).eq("project_id", projectId).maybeSingle(), "bullets", "get");
      if (!point) return { error: "That point is no longer in this role." };
    }
    await saveStory(db, userId, { ...draftStory({ ...parsed.value, capturedAt: new Date().toISOString().slice(0, 10) }), source: "user" });
  } catch {
    return { error: "Couldn't save the story. Try again." };
  }
  refresh();
  return { saved: Date.now() };
}

export async function deleteStoryAction(_prev: PointState, f: FormData): Promise<PointState> {
  const { db, userId } = await ws();
  const id = String(f.get("id") ?? "");
  if (!id) return { error: "Nothing to delete." };
  try {
    await deleteStory(db, userId, id);
  } catch {
    return { error: "Couldn't delete the story. Try again." };
  }
  refresh();
  return { saved: Date.now() };
}

export interface CvIntakeState {
  error?: string;
  /** Roles read from the CV that are not in the bank yet, for the user to confirm. */
  roles?: IntakeRole[];
  /** Things the reading held that the CV does not; left out. */
  dropped?: number;
  /** Roles already in the bank, skipped. */
  known?: number;
  added?: { roles: number; points: number };
}

/** Read a pasted CV into roles and points for the user to confirm. Nothing is stored here, and the CV text is not kept. */
export async function readCvAction(_prev: CvIntakeState, f: FormData): Promise<CvIntakeState> {
  const w = await ws();
  const { db, userId } = w;
  const cv = String(f.get("cv") ?? "").trim();
  if (cv.length < CV_INTAKE.minChars) return { error: "Paste the text of your CV first." };
  if (cv.length > CV_INTAKE.maxChars) return { error: `That is longer than ${CV_INTAKE.maxChars} characters. Paste the work experience part only.` };
  if (!aiReady(w)) return { error: "No AI provider is set up, so reading a CV is off. Add each job by hand below." };

  const model = (await envFor(db, userId)).AI_GATEWAY_SMALL_MODEL ?? GATEWAY_SMALL_MODEL;
  const prompt = buildCvIntakePrompt(cv);
  try {
    const raw = await aiWrite(w, "cv-intake", { model, prompt, json: true, maxOutputTokens: CV_INTAKE.maxOutputTokens }, { cvText: cv });
    if (!w.cannedAi) {
      await logTokens(db, userId, {
        date: new Date().toISOString().slice(0, 10), module: "cv-intake", model, tokensIn: estimateTokens(prompt), tokensOut: estimateTokens(raw),
      }).catch(() => undefined);
    }
    const read = parseCvIntake(raw, cv);
    if (read.roles.length === 0) return { error: "Couldn't find any jobs in that text. Add each job by hand below." };
    const roles = newRoles(read.roles, await listProjects(db, userId));
    if (roles.length === 0) return { error: "Every job in that CV is already in your experience." };
    return { roles, dropped: read.dropped, known: read.roles.length - roles.length };
  } catch (e) {
    if (e instanceof AiCallLimitError) return { error: "You have reached the AI limit for now. Try again later." };
    return { error: "Couldn't read the CV. Try again, or add each job by hand below." };
  }
}

async function storeRoles(db: Awaited<ReturnType<typeof ws>>["db"], userId: string, roles: IntakeRole[]) {
  let points = 0;
  for (const r of roles) {
    const project = await insertProject(db, userId, { name: r.title, org: r.org, dates: r.dates, role: r.title, narrative: "", outcomes: [], skills: [], sectorTags: [] });
    if (r.points.length === 0) continue;
    await insertBullets(db, userId, project.id, r.points.map((text) => ({
      text, roleFamily: "general", skills: [], variants: [], strength: capStrength(DEFAULT_STRENGTH, needsMetric(text)),
    })));
    points += r.points.length;
  }
  return points;
}

/** Store the roles the user ticked after reading a CV. */
export async function saveCvRolesAction(_prev: CvIntakeState, f: FormData): Promise<CvIntakeState> {
  const { db, userId } = await ws();
  const confirmed = parseConfirmedRoles(String(f.get("roles") ?? ""));
  if (!confirmed) return { error: "Tick at least one job to add." };
  try {
    const roles = newRoles(confirmed, await listProjects(db, userId));
    if (roles.length === 0) return { error: "Those jobs are already in your experience." };
    const points = await storeRoles(db, userId, roles);
    refresh();
    return { added: { roles: roles.length, points } };
  } catch {
    refresh();
    return { error: "Couldn't add everything. Check what was saved below, then try again." };
  }
}

/** Add one job by hand: where, as what, and when. */
export async function addRoleAction(_prev: PointState, f: FormData): Promise<PointState> {
  const { db, userId } = await ws();
  const parsed = roleFromForm(f);
  if (!parsed.ok) return { error: parsed.error };
  try {
    if (newRoles([parsed.value], await listProjects(db, userId)).length === 0) return { error: "That job is already in your experience." };
    await storeRoles(db, userId, [parsed.value]);
  } catch {
    return { error: "Couldn't add the job. Try again." };
  }
  refresh();
  return { saved: Date.now() };
}
