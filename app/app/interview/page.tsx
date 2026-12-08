import Link from "next/link";
import { redirect } from "next/navigation";
import { getWorkspace } from "@/lib/db";
import { envFor } from "@/lib/services/settings";
import { fullInterviewSettingsFromEnv } from "@/lib/interview/full-plan";
import { turnSettingsFromEnv } from "@/lib/interview/turn-taking";
import { customQuestionMaxCharsFromEnv } from "@/lib/interview/custom-questions";
import { listApplications } from "@/lib/repos/applications";
import { listAnswers, listAttempts } from "@/lib/repos/answers";
import { listProjects } from "@/lib/repos/projects";
import { listModelAnswers } from "@/lib/repos/model-answers";
import { listRolePlays } from "@/lib/repos/role-plays";
import { listRoleQuestions } from "@/lib/repos/role-questions";
import { listFullSessionSummaries } from "@/lib/repos/full-sessions";
import { listMockSessionSummaries } from "@/lib/repos/mock-sessions";
import { fullInterviewsFor, generalInterviewCard, fullPlanFor } from "@/lib/services/full-interview";
import { matchCompetencies } from "@/lib/stories/competencies";
import { companySlug } from "@/lib/interview/company-questions";
import { weakestArea } from "@/lib/interview/weakest";
import { DIMENSION_HELP, outOfFive } from "@/lib/interview/score";
import { companyPracticeApplication, type PausedPractice } from "@/lib/interview/launch";
import { listCompanyQuestions, listCustomQuestions, questionBank } from "./bank";
import PreparationPage, { type Params } from "./preparation-page";
import { PreparationWorkspace } from "./preparation-header";
import { BehaviouralView } from "./interview-views";
import { DirectStart } from "./direct-start";
import ui from "../ui.module.css";
import styles from "./workspace.module.css";

/** Practice is the entry point. Preparation, history, technical and case URLs still work. */
export default async function Interview({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  if (params.full === "1" || params.view === "prepare" || params.view === "history" || params.case || ((params.prep && params.prep !== "general" || params.company) && !params.launch && !params.mock)) return <PreparationPage searchParams={searchParams} />;
  const w = await getWorkspace();
  if (!w) redirect("/signin");
  const { db, userId } = w;
  const env = await envFor(db, userId);
  const settings = fullInterviewSettingsFromEnv(env);
  const [apps, companyQuestions, custom, answers, attempts, projects, modelAnswers, rolePlays, storedQuestions, fullSessions, quickSessions, cards, general] = await Promise.all([
    listApplications(db, userId), listCompanyQuestions(db, userId), listCustomQuestions(db, userId), listAnswers(db, userId), listAttempts(db, userId), listProjects(db, userId), listModelAnswers(db, userId), listRolePlays(db, userId), listRoleQuestions(db, userId), listFullSessionSummaries(db, userId), listMockSessionSummaries(db, userId),
    settings ? fullInterviewsFor(db, userId, settings) : Promise.resolve([]), settings ? generalInterviewCard(db, userId, settings) : Promise.resolve(null),
  ]);
  const liveApps = apps.filter((a) => a.closedReason === null);
  const questionApplications = Object.fromEntries(storedQuestions.map((q) => [`role:${q.id}`, q.applicationId]));
  // Shared templates remain available in each role's Prepare view. Never silently choose
  // between two jobs at one company for a shared template on the landing page.
  const activeCompanyQuestions = companyQuestions.filter((q) => q.id.startsWith("role:") ? liveApps.some((app) => app.id === questionApplications[q.id]) : liveApps.some((app) => companySlug(app.company) === companySlug(q.company)));
  const company = activeCompanyQuestions.filter((q) => q.id.startsWith("role:") || companyPracticeApplication(q.company, liveApps, params.application) !== null);
  for (const q of company) if (!questionApplications[q.id]) questionApplications[q.id] = companyPracticeApplication(q.company, liveApps, params.application) ?? "";
  const allQuestions = [...questionBank.questions, ...activeCompanyQuestions, ...custom];
  // Shared legacy templates have no saved role. Prepared role IDs are different:
  // their stored question records identify the exact job without guessing.
  const unscoped = quickSessions.flatMap((s) => {
    if (s.questionId.startsWith("role:") && activeCompanyQuestions.some((q) => q.id === s.questionId)) return [];
    const question = s.applicationId === null ? activeCompanyQuestions.find((q) => q.id === s.questionId) : null;
    if (question) return [{ id: s.id, company: question.company }];
    // Draft recovery must not depend on a company's jobs still being open.
    if (s.applicationId === null && (s.questionId.startsWith("company:") || s.questionId.startsWith("role:"))) {
      const slug = s.questionId.split(":")[1];
      const app = apps.find((app) => s.questionId.startsWith("role:") ? app.id === questionApplications[s.questionId] : companySlug(app.company) === slug);
      return [{ id: s.id, company: app?.company ?? "Company practice" }];
    }
    return [];
  });
  const unscopedIds = new Set(unscoped.map((s) => s.id));
  const validApplication = (id: string | null) => id === null || liveApps.some((app) => app.id === id);
  const labelFor = (id: string | null) => { const card = cards.find((c) => c.applicationId === id); return card ? `${card.company} · ${card.role}` : "General practice"; };
  const paused: PausedPractice[] = [
    ...fullSessions.filter((s) => settings && s.status === "running" && validApplication(s.applicationId) && (s.applicationId === null || cards.some((card) => card.applicationId === s.applicationId))).map((s): PausedPractice => ({ id: s.id, context: { kind: "full", applicationId: s.applicationId }, label: labelFor(s.applicationId), updatedAt: s.updatedAt })),
    ...quickSessions.filter((s) => !unscopedIds.has(s.id) && allQuestions.some((q) => q.id === s.questionId) && validApplication(s.applicationId)).map((s): PausedPractice => ({ id: s.id, context: { kind: "question", questionId: s.questionId, applicationId: s.applicationId ?? questionApplications[s.questionId] ?? null }, label: allQuestions.find((q) => q.id === s.questionId)!.text, updatedAt: s.updatedAt })),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const plan = settings && general ? await fullPlanFor(db, userId, null, settings) : null;
  const bullets = projects.flatMap((p) => p.bullets);
  const evidenced = [...new Set(bullets.flatMap((b) => matchCompetencies(`${b.text} ${b.skills.join(" ")}`).map((m) => m.competency)))];
  const launchQuestions = allQuestions.map((q) => {
    let applicationIds: string[] | undefined;
    if (q.id.startsWith("role:")) applicationIds = [questionApplications[q.id]];
    else if ("company" in q && typeof q.company === "string") {
      const slug = companySlug(q.company);
      applicationIds = liveApps.filter((app) => companySlug(app.company) === slug).map((app) => app.id);
    }
    return { id: q.id, text: q.text, ...(applicationIds ? { applicationIds } : {}) };
  });
  // Practice chosen by score (I3): only questions that can still be opened here.
  // `company`, not activeCompanyQuestions: a shared template with two open jobs at one company is not listed here.
  const openable = [...questionBank.questions, ...company, ...custom];
  const weak = weakestArea(attempts.filter((a) => openable.some((q) => q.id === a.questionId)));
  const weakQuestions = weak ? weak.questionIds.flatMap((id) => { const q = openable.find((x) => x.id === id); return q ? [q] : []; }) : [];
  return <PreparationWorkspace><div className={styles.workspace}>
    <Link href="/app/interview/drill" className={`${ui.panel} ${styles.drillCard}`} data-prep-chrome="">
      <span aria-hidden>🔥</span>
      <span><b>Daily drill</b><br /><span className={ui.sub}>Four short stages, spoken. A fix after every answer, feedback after every stage.</span></span>
      <span aria-hidden>›</span>
    </Link>
    <DirectStart userId={userId} applications={liveApps.map(({ id, company, role }) => ({ id, company, role }))} cards={cards} general={general} maxTopics={settings?.maxTopics ?? 0} firstQuestion={plan?.topics[0]?.text ?? null} questions={launchQuestions} paused={paused} unscoped={unscoped} />
    {weak && (!params.tab || params.tab === "behavioural") && !params.q && (
      <section className={`${ui.panel} ${styles.weak}`} aria-labelledby="weak-h" data-prep-chrome="">
        <h2 id="weak-h">Work on {weak.dimension} next</h2>
        <p className={ui.sub}>{DIMENSION_HELP[weak.dimension]}. Your lowest score: {outOfFive(weak.average)} on average over your last {weak.answers} questions.</p>
        <ul className={styles.weakList}>
          {weakQuestions.map((q) => (
            <li key={q.id}><Link href={`/app/interview?${new URLSearchParams({ q: q.id, ...(questionApplications[q.id] ? { application: questionApplications[q.id] } : {}) })}`}>{q.text}</Link></li>
          ))}
        </ul>
      </section>
    )}
    <nav className={ui.tabs} aria-label="Practice" data-prep-chrome="">
      <Link className={ui.tab} href="/app/interview" aria-current={!params.tab || params.tab === "behavioural" ? "page" : undefined}>Questions</Link><Link className={ui.tab} href="/app/interview?prep=general&tab=technical" aria-current={params.tab === "technical" ? "page" : undefined}>Technical</Link><Link className={ui.tab} href="/app/interview?prep=general&tab=casing" aria-current={params.tab === "casing" ? "page" : undefined}>Cases</Link>
    </nav>
    {params.tab && params.tab !== "behavioural" ? <PreparationPage embedded searchParams={searchParams} /> : <BehaviouralView direct userId={userId} questionApplications={questionApplications} groups={questionBank.groups} generic={questionBank.questions} company={company} custom={custom} customMaxChars={customQuestionMaxCharsFromEnv(env) ?? undefined} answers={answers} attempts={attempts} evidenced={evidenced} modelAnswers={modelAnswers} rolePlays={rolePlays} base={{}} turn={turnSettingsFromEnv(env)} />}
  </div></PreparationWorkspace>;
}
