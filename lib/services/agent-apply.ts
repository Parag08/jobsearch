import { z } from "zod";
import { snapshotCv } from "../freeze";
import { applicationGaps } from "../editorial";
import { buildCoverLetterPrompt, buildLetterBrief, checkLetter, letterDate, type LetterBank } from "../cover-letter";
import { parsePointForm } from "../bank/display";
import { cvPageSettingsFromEnv, cvSelectionSettingsFromEnv } from "../cv-page-settings";
import type { Application, Bullet } from "../types";
import { getApplicationCv } from "../repos/cvs";
import { listContacts } from "../repos/contacts";
import { getCoverLetter, saveCoverLetter } from "../repos/cover-letters";
import { getProfile, saveProfile } from "../repos/profiles";
import { deleteBullet, insertBullets, listProjects, updateBullet } from "../repos/projects";
import { findApplication, type AgentDeps } from "./agent-sync";
import { letterText } from "./cover-letter";
import { tailorCv } from "./tailor-cv";

/**
 * The Applying stage for an agent (MCP): build the CV, write the letter, keep the bank and
 * the targets. Each goes through the service or parser the page uses, so the honesty rule,
 * the voice checks and freeze-on-send hold whoever is calling.
 */

/** What `model` records on a letter an agent wrote. */
export const AGENT_LETTER_MODEL = "agent";

export const APPLY_LIMITS = { point: 400, variant: 400, label: 60, skill: 60, firmDetail: 1_000, body: 6_000, name: 200, target: 80, targets: 30 } as const;

const ref = { id: z.string().min(1).optional(), externalRef: z.string().min(1).optional() };
const needsRef = (r: { id?: string; externalRef?: string }) => !!(r.id || r.externalRef);
export const ApplicationRefSchema = z.object(ref).refine(needsRef, "give id or externalRef");

async function ownApplication(deps: AgentDeps, userId: string, r: { id?: string; externalRef?: string }): Promise<Application> {
  const app = await findApplication(deps, userId, r);
  if (app.hasSourcingKit) throw new Error("Use the sourcing tools for this application kit.");
  return app;
}

async function cvView({ db }: AgentDeps, userId: string, app: Application) {
  const projects = await listProjects(db, userId);
  const bullets = projects.flatMap((p) => p.bullets);
  const bank: Record<string, Bullet> = Object.fromEntries(bullets.map((b) => [b.id, b]));
  const orgOf = new Map(projects.flatMap((p) => p.bullets.map((b) => [b.id, p.org] as const)));
  const cv = app.cvVersionId ? await getApplicationCv(db, userId, app.cvVersionId) : null;
  const shown = cv ? cv.sentSnapshot ?? snapshotCv(cv, bank) : null;
  return {
    applicationId: app.id,
    company: app.company,
    role: app.role,
    sent: !!app.appliedAt,
    cv: shown && {
      summaryLine: shown.summaryLine,
      lines: shown.bullets.map((b) => ({ bulletId: b.bulletId, org: orgOf.get(b.bulletId) ?? null, text: b.text })),
      download: `/api/export/${app.id}?format=pdf`,
    },
    gaps: app.jdExtract ? applicationGaps(app.jdExtract, bullets, projects).gaps.map((g) => g.term) : [],
  };
}

export async function getApplicationCvForAgent(deps: AgentDeps, userId: string, r: z.infer<typeof ApplicationRefSchema>) {
  return cvView(deps, userId, await ownApplication(deps, userId, r));
}

/** Rules only, no model: the same call as the page's Build CV, with the user's own CV settings. */
export async function tailorCvForAgent(
  deps: AgentDeps & { env: Record<string, string | undefined> },
  userId: string,
  r: z.infer<typeof ApplicationRefSchema>,
  today: string,
) {
  const app = await ownApplication(deps, userId, r);
  if (app.appliedAt) throw new Error("This application was sent - its CV is frozen.");
  if (!app.jdExtract) throw new Error("This role's posting has not been read yet. Send its text with upsert_application first.");
  const done = await tailorCv(
    { db: deps.db, page: cvPageSettingsFromEnv(deps.env), select: cvSelectionSettingsFromEnv(deps.env) },
    userId,
    app.id,
    today,
  );
  return { ...(await cvView(deps, userId, done.application)), added: done.diff.addBulletIds, removed: done.diff.removeBulletIds };
}

// ---- cover letter ------------------------------------------------------------------------

export const GetCoverLetterSchema = z
  .object({ ...ref, firmDetail: z.string().max(APPLY_LIMITS.firmDetail).optional() })
  .refine(needsRef, "give id or externalRef");

/** The stored letter, and with a firm detail the brief to write one from (the page's own prompt). */
export async function getCoverLetterForAgent(
  deps: AgentDeps & { bank: LetterBank },
  userId: string,
  input: z.infer<typeof GetCoverLetterSchema>,
) {
  const { db, bank } = deps;
  const app = await ownApplication(deps, userId, input);
  const [letter, profile] = await Promise.all([getCoverLetter(db, userId, app.id), getProfile(db, userId)]);
  const name = profile?.displayName ?? "";
  let brief: string | null = null;
  if (input.firmDetail?.trim() && app.jdExtract) {
    const [projects, contacts, view] = await Promise.all([listProjects(db, userId), listContacts(db, userId), cvView(deps, userId, app)]);
    const built = buildLetterBrief({
      jd: app.jdExtract,
      gaps: applicationGaps(app.jdExtract, projects.flatMap((p) => p.bullets), projects).gaps,
      cvBullets: (view.cv?.lines ?? []).flatMap((l) => (l.text ? [l.text] : [])),
      contacts,
      firmDetail: input.firmDetail,
      bank,
      applicantName: name,
    });
    if (!("needs" in built)) brief = buildCoverLetterPrompt(built);
  }
  return {
    applicationId: app.id,
    sent: !!app.appliedAt,
    letter: letter && {
      text: letterText(letter, bank, name),
      paragraphs: letter.paragraphs,
      firmDetail: letter.firmDetail,
      issues: letter.issues,
      writtenBy: letter.edited ? "user" : letter.model === AGENT_LETTER_MODEL ? "agent" : "app",
    },
    brief,
  };
}

export const SaveCoverLetterSchema = z
  .object({
    ...ref,
    body: z.string().min(1).max(APPLY_LIMITS.body),
    firmDetail: z.string().min(1).max(APPLY_LIMITS.firmDetail),
    recipient: z.string().max(APPLY_LIMITS.name).optional(),
    teamName: z.string().max(APPLY_LIMITS.name).optional(),
    force: z.boolean().optional(),
    confirmedByUser: z.boolean().optional(),
  })
  .refine(needsRef, "give id or externalRef");

/**
 * Store a letter body the agent wrote. It gets the page's voice and number checks, and the
 * issues come back. A letter the user edited, or one the app drafted, is kept unless
 * `force` with `confirmedByUser`; a sent letter never changes.
 */
export async function saveCoverLetterForAgent(
  deps: AgentDeps & { bank: LetterBank },
  userId: string,
  input: z.infer<typeof SaveCoverLetterSchema>,
  today: string,
) {
  const { db, bank } = deps;
  const app = await ownApplication(deps, userId, input);
  if (app.appliedAt) throw new Error("This application was sent - its cover letter is frozen with the CV.");
  const firmDetail = input.firmDetail.trim();
  if (!firmDetail) throw new Error("firmDetail is required: one specific thing about the firm, from the user's own research.");
  const existing = await getCoverLetter(db, userId, app.id);
  const theirs = existing && (existing.edited || existing.model !== AGENT_LETTER_MODEL);
  if (theirs && !(input.force && input.confirmedByUser)) {
    return { saved: false as const, kept: existing.edited ? "user" : "app", hint: "Ask the user, then resend with force and confirmedByUser." };
  }
  const { paragraphs, issues } = checkLetter(input.body, { allowedText: `${bank.logistics} ${firmDetail}`, wordRange: bank.wordRange });
  if (!paragraphs.length) throw new Error("The letter body is empty.");
  await saveCoverLetter(db, userId, app.id, {
    recipient: input.recipient?.trim() ?? existing?.recipient ?? "",
    teamName: input.teamName?.trim() || existing?.teamName || `${app.company} Recruitment Team`,
    firmDetail,
    date: letterDate(today),
    paragraphs,
    issues,
    model: AGENT_LETTER_MODEL,
    generatedAt: today,
    edited: false,
  });
  return { saved: true as const, issues, download: `/api/export/${app.id}?format=pdf&doc=letter` };
}

// ---- bank --------------------------------------------------------------------------------

const variant = z.object({ label: z.string().max(APPLY_LIMITS.label), text: z.string().min(1).max(APPLY_LIMITS.variant) });
const pointFields = {
  text: z.string().min(1).max(APPLY_LIMITS.point),
  strength: z.number().int().min(1).max(5).optional(),
  roleFamily: z.string().max(APPLY_LIMITS.skill).optional(),
  skills: z.array(z.string().max(APPLY_LIMITS.skill)).max(20).optional(),
  variants: z.array(variant).max(8).optional(),
};
const confirmed = z.literal(true, "confirmedByUser must be true: a CV point is a claim only the user can make");

export const AddPointSchema = z.object({ projectId: z.string().min(1), ...pointFields, confirmedByUser: confirmed });
export const UpdatePointSchema = z.object({
  bulletId: z.string().min(1),
  ...pointFields,
  text: pointFields.text.optional(),
  confirmedByUser: confirmed,
});
export const RemovePointSchema = z.object({ bulletId: z.string().min(1), confirmedByUser: confirmed });

type PointFields = { text: string; strength?: number; roleFamily?: string; skills?: string[]; variants?: { label: string; text: string }[] };

/** Through the bank page's own parser, so slugs, the strength cap and variants match the app. */
function parsePoint(p: PointFields) {
  const f = new FormData();
  f.set("text", p.text);
  f.set("strength", String(p.strength ?? 3));
  f.set("roleFamily", p.roleFamily ?? "");
  f.set("skills", (p.skills ?? []).join(","));
  for (const v of p.variants ?? []) {
    f.append("variantLabel", v.label);
    f.append("variantText", v.text);
  }
  const parsed = parsePointForm(f);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const pointOut = (b: Bullet) => ({ id: b.id, projectId: b.projectId, text: b.text, strength: b.strength ?? null, roleFamily: b.roleFamily, skills: b.skills, variants: b.variants ?? [] });

async function ownBullet({ db }: AgentDeps, userId: string, bulletId: string): Promise<Bullet> {
  const found = (await listProjects(db, userId)).flatMap((p) => p.bullets).find((b) => b.id === bulletId);
  if (!found) throw new Error(`No CV point ${bulletId}.`);
  return found;
}

export async function addPointForAgent(deps: AgentDeps, userId: string, input: z.infer<typeof AddPointSchema>) {
  const project = (await listProjects(deps.db, userId)).find((p) => p.id === input.projectId);
  if (!project) throw new Error(`No project ${input.projectId}. Use list_projects.`);
  const [created] = await insertBullets(deps.db, userId, project.id, [parsePoint(input)]);
  return { point: pointOut(created!) };
}

export async function updatePointForAgent(deps: AgentDeps, userId: string, input: z.infer<typeof UpdatePointSchema>) {
  const current = await ownBullet(deps, userId, input.bulletId);
  const next = parsePoint({
    text: input.text ?? current.text,
    strength: input.strength ?? current.strength,
    roleFamily: input.roleFamily ?? current.roleFamily,
    skills: input.skills ?? current.skills,
    variants: input.variants ?? current.variants,
  });
  return { point: pointOut(await updateBullet(deps.db, userId, current.id, next)) };
}

export async function removePointForAgent(deps: AgentDeps, userId: string, input: z.infer<typeof RemovePointSchema>) {
  const current = await ownBullet(deps, userId, input.bulletId);
  await deleteBullet(deps.db, userId, current.id);
  return { removed: current.id };
}

// ---- targets -----------------------------------------------------------------------------

const targetList = z.array(z.string().min(1).max(APPLY_LIMITS.target)).max(APPLY_LIMITS.targets);
export const SetTargetsSchema = z
  .object({ geos: targetList.optional(), titles: targetList.optional(), excludedTitles: targetList.optional() })
  .refine((t) => t.geos || t.titles || t.excludedTitles, "give geos, titles or excludedTitles");

const tidy = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

export async function getTargetsForAgent({ db }: AgentDeps, userId: string) {
  const p = await getProfile(db, userId);
  return { geos: p?.targetGeos ?? [], titles: p?.targetTitles ?? [], excludedTitles: p?.excludedTitles ?? [] };
}

/** The cities and job titles sourcing filters on. A list given replaces the stored one. */
export async function setTargetsForAgent(deps: AgentDeps, userId: string, input: z.infer<typeof SetTargetsSchema>) {
  const profile = await getProfile(deps.db, userId);
  if (!profile) throw new Error("No profile yet. Sign in to JobSearch once first.");
  await saveProfile(deps.db, {
    ...profile,
    ...(input.geos && { targetGeos: tidy(input.geos) }),
    ...(input.titles && { targetTitles: tidy(input.titles) }),
    ...(input.excludedTitles && { excludedTitles: tidy(input.excludedTitles) }),
  });
  return getTargetsForAgent(deps, userId);
}
