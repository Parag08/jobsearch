import type { Taxonomy } from "../editorial/score";
import { LetterBankSchema, type LetterBank } from "../cover-letter";
import {
  ApplicationSchema,
  BulletSchema,
  ContactSchema,
  MasterCvSchema,
  ProjectSchema,
  SectorNodeSchema,
  SourcedJobSchema,
  TokenLedgerEntrySchema,
  type Application,
  type Bullet,
  type BulletVariant,
  type ClosedReason,
  type Contact,
  type Interaction,
  type JdExtract,
  type MasterCv,
  type Project,
  type SectorNode,
  type SourcedJob,
  type Stage,
  type TokenLedgerEntry,
  type Warmth,
} from "../types";
import type { CvDiff } from "../cv-diff";

/**
 * Row shapes mirror supabase/schema.sql exactly (snake_case; DB-defaulted
 * columns optional). Mappers here are the ONLY place snake<->camel lives.
 * Domain ids can be provisional (slug/synthetic) - inserts omit id and the
 * DB-generated uuid comes back on the returned row.
 */

export interface ProfileRow {
  sourcing_evidence?: string[];
  daily_sourcing_target?: number;
  user_id: string;
  display_name: string;
  target_geos: string[];
  role_families: string[];
  /** Added by migration 0003; absent on rows read before it ran. */
  target_titles?: string[];
  excluded_titles?: string[];
  /** Added by migration 0005: org name -> max CV points from that org. */
  org_caps?: Record<string, number>;
  /** Added by migration 0035: the user's cover-letter bank; null until they have one. */
  letter_bank?: unknown;
  /** Added by migration 0008: the user's tag vocabulary ({tags, seniorityHints}). */
  taxonomy?: Taxonomy | Record<string, never>;
  networks: unknown[];
  visa_context: string | null;
  premium_llm_budget_usd_month: number;
  contact_lines: string[];
  cv_extras: unknown[];
  created_at?: string;
}

export interface SectorRow {
  id: string;
  user_id: string;
  path: string[];
  role_family?: string | null;
  skills: Record<string, number>;
  companies: string[];
  titles: string[];
  jd_count: number;
  summary: string;
  updated_at?: string;
}

export interface ProjectRow {
  id: string;
  user_id: string;
  name: string;
  org: string;
  dates: string | null;
  role: string | null;
  narrative: string;
  outcomes: string[];
  skills: string[];
  sector_tags: string[];
  created_at?: string;
}

export interface BulletRow {
  id: string;
  user_id: string;
  project_id: string;
  role_family: string;
  text: string;
  skills: string[];
  variants: BulletVariant[];
  strength: number;
}

export interface MasterCvRow {
  id: string;
  user_id: string;
  role_family: string;
  summary_line: string;
  bullet_ids: string[];
  version: number;
  updated_at?: string;
}

export interface ApplicationCvRow {
  id: string;
  user_id: string;
  master_cv_id: string;
  diff: CvDiff;
  bullet_ids: string[];
  summary_line: string;
  file_path: string | null;
  /** DESIGN.md section 2 "freeze on send": written once on the -> applied transition. */
  sent_snapshot?: SentSnapshot | null;
  sent_at?: string | null;
  created_at?: string;
}

/** The resolved text of a CV as it left the user's hands. text is null for a bullet the bank no longer holds. */
export interface SentSnapshot {
  bullets: { bulletId: string; text: string | null }[];
  summaryLine: string;
}

export interface WatchlistRow {
  company_id?: string | null;
  last_attempt_at?: string | null;
  last_success_at?: string | null;
  last_check_failed?: boolean | null;
  id: string;
  user_id: string;
  company: string;
  careers_url: string;
  ats: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "unknown";
  token: string | null;
  active: boolean;
  added_at: string;
  created_at?: string;
}

export interface StoryRow {
  id: string;
  user_id: string;
  project_id: string;
  bullet_id: string | null;
  situation: string;
  task: string;
  action: string;
  result: string;
  competencies: string[];
  numbers: string[];
  captured_at: string;
  /** Added by migration 0016 (agent prep). */
  external_ref?: string | null;
  source?: "user" | "agent";
  provenance?: string | null;
  updated_at?: string | null;
}

export interface ApplicationRow {
  sourcing_revision?: number;
  company_id?: string | null;
  sourcing_kit?: unknown;
  id: string;
  user_id: string;
  company: string;
  role: string;
  sector_id: string | null;
  stage: Stage;
  closed_reason: ClosedReason | null;
  jd_extract: JdExtract | null;
  jd_raw: string | null;
  cv_id: string | null;
  referral_contact_id: string | null;
  next_action: string | null;
  saved_at: string;
  applied_at: string | null;
  updated_at: string;
  /** Added by migration 0007 (lib/repos/cover-letters.ts). */
  cover_letter?: unknown;
  /** Added by migration 0009 (agent sync): written only by lib/repos/applications.ts setSyncFields. */
  external_ref?: string | null;
  apply_url?: string | null;
  status_note?: string | null;
}

export interface ContactRow {
  company_id?: string | null;
  id: string;
  user_id: string;
  name: string;
  network: { name: string; class: string | null; campus: string | null } | null;
  company: string | null;
  role: string | null;
  location: string | null;
  warmth: Warmth;
  status: Contact["status"];
  interests: string[];
  next_followup: string | null;
  rolling_summary: string;
  /** Added by migration 0009 (agent sync). */
  external_ref?: string | null;
  /** Added by migration 0015 (Network tab). */
  linkedin_url?: string | null;
  created_at?: string;
}

/** A personal agent token (migration 0009). Only the hash is stored. */
export interface ApiTokenRow {
  id: string;
  user_id: string;
  name: string;
  token_hash: string;
  created_at?: string;
  last_used_at?: string | null;
  revoked_at?: string | null;
  scope?: "read" | "write";
  expires_at?: string;
  window_start?: string | null;
  window_count?: number;
}

/** A generated gap plan, one per (user, role family) (migration 0010). `plan` is a StoredRolePlan. */
export interface RolePlanRow {
  id: string;
  user_id: string;
  role_family: string;
  plan: unknown;
  generated_at: string;
}

export interface InteractionRow {
  id: string;
  user_id: string;
  contact_id: string;
  date: string;
  channel: Interaction["channel"];
  summary: string;
  raw_text: string | null;
}

export interface SourcedJobRow {
  sourcing_review?: unknown;
  sourcing_board_url?: string | null;
  company_id?: string | null;
  sourcing_decision?: "picked" | "later" | "dismissed" | "available" | null;
  id: string;
  user_id: string;
  source: string;
  external_id: string | null;
  title: string;
  company: string;
  location: string | null;
  url: string | null;
  posted_at: string | null;
  score: number | null;
  status: SourcedJob["status"];
  /** Consecutive refreshes the posting was missing from a board that answered (migration 0004). */
  missed_refreshes?: number;
  created_at?: string;
}

export interface BriefItem {
  title: string;
  why: string;
  url: string | null;
  /** Where in the app the item is dealt with; absent on briefs saved before it existed. */
  page?: "network" | "pipeline" | "roles";
}

export interface BriefRow {
  id: string;
  user_id: string;
  date: string;
  items: BriefItem[];
}

export interface TokenLedgerRow {
  id?: string | number;
  user_id: string;
  date: string;
  module: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
}

/**
 * Company directory row - the ONLY table with no user_id. The directory is
 * shared reference data (DESIGN.md section 4), so every user reads the same
 * rows and only the sync script writes them.
 */
export interface CompanyRow {
  id: string;
  name: string;
  type: string;
  careers_url: string;
  ats: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "unknown";
  token: string | null;
  confirmed: boolean;
  probed_at: string | null;
  created_at?: string;
}

export interface RowMap {
  company_imports: CompanyImportRow;
  sourcing_companies: SourcingCompanyRow;
  profiles: ProfileRow;
  sectors: SectorRow;
  projects: ProjectRow;
  bullets: BulletRow;
  master_cvs: MasterCvRow;
  application_cvs: ApplicationCvRow;
  applications: ApplicationRow;
  contacts: ContactRow;
  interactions: InteractionRow;
  sourced_jobs: SourcedJobRow;
  briefs: BriefRow;
  token_ledger: TokenLedgerRow;
  watchlist: WatchlistRow;
  stories: StoryRow;
  companies: CompanyRow;
  interview_answers: InterviewAnswerRow;
  interview_attempts: InterviewAttemptRow;
  case_sessions: CaseSessionRow;
  api_tokens: ApiTokenRow;
  role_plans: RolePlanRow;
  interview_custom_questions: InterviewCustomQuestionRow;
  interview_role_questions: InterviewRoleQuestionRow;
  interview_model_answers: InterviewModelAnswerRow;
  interview_full_sessions: InterviewFullSessionRow;
  interview_role_plays: InterviewRolePlayRow;
  user_settings: UserSettingsRow;
  interviewer_ratings: InterviewerRatingRow;
  application_stage_events: ApplicationStageEventRow;
  agent_activity: AgentActivityRow;
  application_outcomes: ApplicationOutcomeRow;
  ai_calls: AiCallRow;
  interview_mock_sessions: InterviewMockSessionRow;
  interview_drill_attempts: InterviewDrillAttemptRow;
  interview_drill_reviews: InterviewDrillReviewRow;
}

/** One model call made for a user (migration 0025); written only by the take_ai_call function. */
export interface AiCallRow {
  id: string;
  user_id: string;
  at: string;
}

/** A running quick mock interview (migration 0025), kept on the server until it is scored. */
export interface InterviewMockSessionRow {
  id: string;
  user_id: string;
  question_id: string;
  status: "running" | "done";
  session: unknown;
  created_at?: string;
  updated_at?: string;
}

export interface SourcingCompanyRow {
  id: string;
  user_id: string;
  name: string;
  identity: string;
  website: string | null;
  active: boolean;
  import_id?: string | null;
  research: unknown;
  research_version: number;
  research_requested: boolean;
  role_family?: string | null;
  role_need?: string | null;
  sponsor_signal?: string | null;
  route_in?: string | null;
  fit_note?: string | null;
  fit_assessed_at?: string | null;
}

export interface CompanyImportRow {
  id: string;
  user_id: string;
  created_at: string;
  new_count: number;
  reused_count: number;
  skipped_count: number;
  undone_count: number | null;
  company_ids: string[];
}

/** One full mock interview (migration 0017); `session` is the whole FullSession, saved every turn. */
export interface InterviewFullSessionRow {
  id: string;
  user_id: string;
  application_id: string | null;
  status: "running" | "done";
  session: unknown;
  scores: Record<string, number> | null;
  overall: number | string | null;
  strengths: string[];
  improvements: string[];
  per_topic: unknown;
  moments: unknown;
  model: string;
  created_at?: string;
  updated_at?: string;
}

/** A role-play for one question id (migration 0017). */
export interface InterviewRolePlayRow {
  id: string;
  user_id: string;
  question_id: string;
  lines: unknown;
  source: "ai" | "agent";
  based_on: string;
  model: string | null;
  created_at?: string;
  updated_at?: string;
}

/** What happened to a closed application (migration 0030); one per application. */
export interface ApplicationOutcomeRow {
  application_id: string;
  user_id: string;
  reached_stage: Stage | null;
  closed_by: "me" | "them" | "nobody";
  notes: string;
  updated_at?: string;
}

/** A question the user typed for themselves (migration 0011); its question id is `custom:<id>`. */
export interface InterviewCustomQuestionRow {
  id: string;
  user_id: string;
  text: string;
  created_at: string;
  /** Added by migration 0016 (agent prep). */
  external_ref?: string | null;
  competency?: string | null;
  tag?: string | null;
}

/** A question prepared for one application's interview (migration 0012); its question id is `role:<id>`. */
export interface InterviewRoleQuestionRow {
  id: string;
  user_id: string;
  application_id: string;
  external_ref: string;
  round: string | null;
  interviewer: string | null;
  position: number;
  competency: string;
  text: string;
  short: string | null;
  look_for: string;
  context: string | null;
  source: string | null;
  created_at: string;
  updated_at: string;
}

/** A model answer for one question id (migration 0013). */
export interface InterviewModelAnswerRow {
  id: string;
  user_id: string;
  question_id: string;
  text: string;
  source: "agent" | "ai" | "user";
  created_at: string;
  updated_at: string;
}

/** One attempt at a case interview; `session` is the whole CaseSession, saved every turn. */
export interface CaseSessionRow {
  id: string;
  user_id: string;
  case_id: string;
  status: "running" | "done";
  session: unknown;
  scores: Record<string, number> | null;
  overall: number | null;
  strengths: string[];
  improvements: string[];
  per_question: unknown;
  model: string;
  created_at?: string;
  updated_at?: string;
}

/** One written answer per (user, question id from data/interview/questions.json). */
export interface InterviewAnswerRow {
  id: string;
  user_id: string;
  question_id: string;
  mode: "free" | "star";
  body: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  updated_at?: string;
}

/** One spoken practice attempt. Transcript only - audio is never stored. */
export interface InterviewAttemptRow {
  id: string;
  user_id: string;
  question_id: string;
  transcript: string;
  duration_seconds: number | null;
  scores: Record<string, number>;
  overall: number;
  strengths: string[];
  improvements: string[];
  model: string;
  created_at?: string;
}
export type TableName = keyof RowMap;
export type RowOf<T extends TableName> = RowMap[T];

// ---- domain shapes that only exist at the DB edge (no module logic on them) --

export interface Profile {
  userId: string;
  displayName: string;
  targetGeos: string[];
  roleFamilies: string[];
  /** Title phrases a sourced role must contain (lib/watchlist/targets.ts). */
  targetTitles: string[];
  /** Title phrases that rule a sourced role out. */
  excludedTitles: string[];
  networks: unknown[];
  visaContext: string | null;
  premiumLlmBudgetUsdMonth: number;
  /** CV header lines (LinkedIn, emails, phones) - rendered, never matched on. */
  contactLines: string[];
  /** The CV's closing blocks: languages, skills, technologies, interests. */
  cvExtras: unknown[];
  /** Org name -> max CV points from that org (CLAUDE.md rule 3). DATA, from the corpus. */
  orgCaps?: Record<string, number>;
  /** The user's tag vocabulary: JD phrases -> tags, read by the CV scorer. DATA, from the corpus. */
  taxonomy?: Taxonomy;
  /** The user's own cover-letter sentences (CLAUDE.md rule 4). Absent = the neutral bank. */
  letterBank?: LetterBank;
}

export interface Brief {
  date: string;
  items: BriefItem[];
}

/** A persisted tailored CV (cv-diff's ApplicationCv is the pure compute shape). */
export interface StoredApplicationCv {
  id: string;
  masterCvId: string;
  diff: CvDiff;
  bulletIds: string[];
  summaryLine: string;
  filePath: string | null;
  sentSnapshot?: SentSnapshot | null;
  sentAt?: string | null;
}

// ---- mappers: row -> domain (zod-parsed at the boundary) ----------------------

export function toSectorNode(r: SectorRow): SectorNode {
  return SectorNodeSchema.parse({
    id: r.id,
    path: r.path,
    skills: r.skills,
    companies: r.companies,
    titles: r.titles,
    jdCount: r.jd_count,
    summary: r.summary,
  });
}

export function toApplication(r: ApplicationRow): Application {
  return ApplicationSchema.parse({
    ...(r.company_id !== undefined && { companyId: r.company_id }),
    ...(r.sourcing_kit != null && { hasSourcingKit: true }),
    id: r.id,
    company: r.company,
    role: r.role,
    sectorId: r.sector_id,
    stage: r.stage,
    closedReason: r.closed_reason,
    jdExtract: r.jd_extract,
    cvVersionId: r.cv_id,
    referralContactId: r.referral_contact_id,
    nextAction: r.next_action,
    savedAt: r.saved_at,
    appliedAt: r.applied_at,
    updatedAt: r.updated_at,
    externalRef: r.external_ref ?? null,
    applyUrl: r.apply_url ?? null,
    statusNote: r.status_note ?? null,
  });
}

export function toBullet(r: BulletRow): Bullet {
  return BulletSchema.parse({
    id: r.id,
    projectId: r.project_id,
    roleFamily: r.role_family,
    text: r.text,
    skills: r.skills,
    variants: r.variants,
    strength: r.strength,
  });
}

export function toProject(r: ProjectRow, bullets: Bullet[]): Project {
  return ProjectSchema.parse({
    id: r.id,
    name: r.name,
    org: r.org,
    dates: r.dates,
    role: r.role,
    narrative: r.narrative,
    outcomes: r.outcomes,
    skills: r.skills,
    sectorTags: r.sector_tags,
    bullets,
  });
}

export function toMasterCv(r: MasterCvRow): MasterCv {
  return MasterCvSchema.parse({
    id: r.id,
    roleFamily: r.role_family,
    summaryLine: r.summary_line,
    bulletIds: r.bullet_ids,
    version: r.version,
  });
}

export function toStoredApplicationCv(r: ApplicationCvRow): StoredApplicationCv {
  return {
    id: r.id,
    masterCvId: r.master_cv_id,
    diff: r.diff,
    bulletIds: r.bullet_ids,
    summaryLine: r.summary_line,
    filePath: r.file_path,
    sentSnapshot: r.sent_snapshot ?? null,
    sentAt: r.sent_at ?? null,
  };
}

export function toInteraction(r: InteractionRow): Interaction {
  return { id: r.id, date: r.date, channel: r.channel, summary: r.summary };
}

export function toContact(r: ContactRow, interactions: Interaction[] = []): Contact {
  return ContactSchema.parse({
    ...(r.company_id !== undefined && { companyId: r.company_id }),
    id: r.id,
    name: r.name,
    network: r.network,
    company: r.company,
    role: r.role,
    location: r.location,
    warmth: r.warmth,
    status: r.status,
    interests: r.interests,
    interactions,
    nextFollowup: r.next_followup,
    externalRef: r.external_ref ?? null,
    linkedinUrl: r.linkedin_url ?? null,
  });
}

export function toSourcedJob(r: SourcedJobRow): SourcedJob {
  return SourcedJobSchema.parse({
    ...(r.company_id !== undefined && { companyId: r.company_id }),
    ...(r.sourcing_board_url !== undefined && { sourcingBoardUrl: r.sourcing_board_url }),
    id: r.id,
    source: r.source,
    externalId: r.external_id,
    title: r.title,
    company: r.company,
    location: r.location,
    url: r.url,
    postedAt: r.posted_at,
    score: r.score,
    status: r.status,
  });
}

export function toTokenLedgerEntry(r: TokenLedgerRow): TokenLedgerEntry {
  return TokenLedgerEntrySchema.parse({
    date: r.date,
    module: r.module,
    model: r.model,
    tokensIn: r.tokens_in,
    tokensOut: r.tokens_out,
  });
}

export function toBrief(r: BriefRow): Brief {
  return { date: r.date, items: r.items };
}

export function toProfile(r: ProfileRow): Profile {
  return {
    userId: r.user_id,
    displayName: r.display_name,
    targetGeos: r.target_geos,
    roleFamilies: r.role_families,
    targetTitles: r.target_titles ?? [],
    excludedTitles: r.excluded_titles ?? [],
    networks: r.networks,
    visaContext: r.visa_context,
    premiumLlmBudgetUsdMonth: r.premium_llm_budget_usd_month,
    contactLines: r.contact_lines,
    cvExtras: r.cv_extras,
    orgCaps: r.org_caps ?? {},
    ...(r.taxonomy && "tags" in r.taxonomy ? { taxonomy: r.taxonomy as Taxonomy } : {}),
    ...letterBankOf(r.letter_bank),
  };
}

function letterBankOf(json: unknown): { letterBank?: LetterBank } {
  const parsed = LetterBankSchema.safeParse(json);
  return parsed.success ? { letterBank: parsed.data } : {};
}

// ---- mappers: domain -> row (inserts omit id: the DB generates uuids) ---------

export function sectorRow(userId: string, node: SectorNode): Omit<SectorRow, "id"> {
  return {
    user_id: userId,
    path: node.path,
    skills: node.skills,
    companies: node.companies,
    titles: node.titles,
    jd_count: node.jdCount,
    summary: node.summary,
  };
}

export function applicationPatch(
  app: Omit<Application, "id">,
): Omit<ApplicationRow, "id" | "user_id" | "jd_raw"> {
  return {
    company: app.company,
    role: app.role,
    sector_id: app.sectorId,
    stage: app.stage,
    closed_reason: app.closedReason,
    jd_extract: app.jdExtract,
    cv_id: app.cvVersionId,
    referral_contact_id: app.referralContactId,
    next_action: app.nextAction,
    saved_at: app.savedAt,
    applied_at: app.appliedAt,
    updated_at: app.updatedAt,
  };
}

export function applicationRow(
  userId: string,
  app: Omit<Application, "id">,
  jdRaw: string | null = null,
): Omit<ApplicationRow, "id"> {
  return { user_id: userId, jd_raw: jdRaw, ...applicationPatch(app) };
}

export function projectRow(
  userId: string,
  p: Omit<Project, "id" | "bullets">,
): Omit<ProjectRow, "id"> {
  return {
    user_id: userId,
    name: p.name,
    org: p.org,
    dates: p.dates,
    role: p.role,
    narrative: p.narrative,
    outcomes: p.outcomes,
    skills: p.skills,
    sector_tags: p.sectorTags,
  };
}

export function bulletRow(
  userId: string,
  projectId: string,
  b: Omit<Bullet, "id" | "projectId">,
): Omit<BulletRow, "id"> {
  return {
    user_id: userId,
    project_id: projectId,
    role_family: b.roleFamily,
    text: b.text,
    skills: b.skills,
    variants: b.variants ?? [],
    strength: b.strength ?? 3,
  };
}

export function masterCvRow(userId: string, cv: Omit<MasterCv, "id">): Omit<MasterCvRow, "id"> {
  return {
    user_id: userId,
    role_family: cv.roleFamily,
    summary_line: cv.summaryLine,
    bullet_ids: cv.bulletIds,
    version: cv.version,
  };
}

export function applicationCvRow(
  userId: string,
  cv: Omit<StoredApplicationCv, "id">,
): Omit<ApplicationCvRow, "id"> {
  return {
    user_id: userId,
    master_cv_id: cv.masterCvId,
    diff: cv.diff,
    bullet_ids: cv.bulletIds,
    summary_line: cv.summaryLine,
    file_path: cv.filePath,
  };
}

export function contactPatch(
  c: Omit<Contact, "id" | "interactions">,
): Omit<ContactRow, "id" | "user_id" | "rolling_summary"> {
  return {
    name: c.name,
    network: c.network,
    company: c.company,
    role: c.role,
    location: c.location,
    warmth: c.warmth,
    status: c.status,
    interests: c.interests,
    next_followup: c.nextFollowup,
    // Left out when unknown, so an update that never saw the link keeps it.
    ...(c.linkedinUrl !== undefined ? { linkedin_url: c.linkedinUrl } : {}),
  };
}

export function contactRow(
  userId: string,
  c: Omit<Contact, "id" | "interactions">,
): Omit<ContactRow, "id"> {
  return { user_id: userId, rolling_summary: "", ...contactPatch(c) };
}

export function interactionRow(
  userId: string,
  contactId: string,
  i: Interaction,
  rawText: string | null = null,
): Omit<InteractionRow, "id"> {
  return {
    user_id: userId,
    contact_id: contactId,
    date: i.date,
    channel: i.channel,
    summary: i.summary,
    raw_text: rawText,
  };
}

export function sourcedJobRow(userId: string, j: Omit<SourcedJob, "id">): Omit<SourcedJobRow, "id"> {
  return {
    user_id: userId,
    ...(j.companyId !== undefined && { company_id: j.companyId }),
    ...(j.sourcingBoardUrl !== undefined && { sourcing_board_url: j.sourcingBoardUrl, missed_refreshes: 0 }),
    source: j.source,
    external_id: j.externalId,
    title: j.title,
    company: j.company,
    location: j.location,
    url: j.url,
    posted_at: j.postedAt,
    score: j.score,
    status: j.status,
  };
}

export function briefRow(userId: string, b: Brief): Omit<BriefRow, "id"> {
  return { user_id: userId, date: b.date, items: b.items };
}

export function tokenLedgerRow(userId: string, e: TokenLedgerEntry): TokenLedgerRow {
  return {
    user_id: userId,
    date: e.date,
    module: e.module,
    model: e.model,
    tokens_in: e.tokensIn,
    tokens_out: e.tokensOut,
  };
}

export function profileRow(p: Profile): ProfileRow {
  return {
    user_id: p.userId,
    display_name: p.displayName,
    target_geos: p.targetGeos,
    role_families: p.roleFamilies,
    target_titles: p.targetTitles,
    excluded_titles: p.excludedTitles,
    networks: p.networks,
    visa_context: p.visaContext,
    premium_llm_budget_usd_month: p.premiumLlmBudgetUsdMonth,
    contact_lines: p.contactLines,
    cv_extras: p.cvExtras,
    org_caps: p.orgCaps ?? {},
    taxonomy: p.taxonomy ?? {},
    ...(p.letterBank ? { letter_bank: p.letterBank } : {}),
  };
}

/** One user's settings (migration 0018): env key -> value, as text. */
export interface UserSettingsRow {
  user_id: string;
  values: Record<string, string>;
  updated_at?: string;
}

/** One stage change of an application (migration 0027); written only by the DB trigger. */
export interface ApplicationStageEventRow {
  id: string;
  user_id: string;
  application_id: string;
  from_stage: Stage | null;
  to_stage: Stage;
  closed_reason: ClosedReason | null;
  at: string;
  backfilled: boolean;
}

/** Your verdict on one interviewer line of a full interview (migration 0019). */
export interface InterviewerRatingRow {
  id: string;
  user_id: string;
  session_id: string;
  turn_index: number;
  rating: "good" | "bad";
  better: string | null;
  updated_at?: string;
}

/** One change a connected assistant made over MCP (migration 0028); written only by /api/mcp. */
export interface AgentActivityRow {
  id: string;
  user_id: string;
  tool: string;
  target: string | null;
  ok: boolean;
  at: string;
}

/** One checked answer in the daily drill (migration 0032). `day` is the user's local date. */
export interface InterviewDrillAttemptRow {
  id: string;
  user_id: string;
  day: string;
  stage: string;
  question_id: string;
  question: string;
  attempt: number;
  transcript: string;
  seconds: number | null;
  words: number;
  fillers: number;
  checks: unknown;
  score: number;
  fix: string;
  rewrite: string | null;
  progress: string;
  xp: number;
  model: string;
  created_at?: string;
}

/** The feedback for one finished stage of one day's drill (migration 0032). */
export interface InterviewDrillReviewRow {
  id: string;
  user_id: string;
  day: string;
  stage: string;
  review: unknown;
  created_at?: string;
}
