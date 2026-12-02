"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FullInterviewCard } from "@/lib/services/full-interview";
import { canLaunchPractice, interviewPreferences, lastPracticeKey, launchHref, PREFERENCES_KEY, readLastPractice, type InterviewPreferences, type PausedPractice, type PracticeContext } from "@/lib/interview/launch";
import { TONES } from "@/lib/interview/mock";
import { LANGS, recognitionCtor } from "./speech";
import ui from "../ui.module.css";
import styles from "./workspace.module.css";

export function DirectStart({ userId, applications, cards, general, maxTopics, firstQuestion, questions, paused, unscoped }: { userId: string; applications: { id: string; company: string; role: string }[]; cards: FullInterviewCard[]; general: FullInterviewCard | null; maxTopics: number; firstQuestion: string | null; questions: { id: string; text: string; applicationIds?: string[] }[]; paused: PausedPractice[]; unscoped: { id: string; company: string }[] }) {
  const [last, setLast] = useState<PracticeContext>({ kind: "full", applicationId: null });
  const [preferences, setPreferences] = useState(() => interviewPreferences(null));
  const [options, setOptions] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    setCanListen(recognitionCtor() !== null);
    try {
      setLast(readLastPractice(localStorage.getItem(lastPracticeKey(userId)), { applications: applications.map((app) => app.id), questions: questions.map((q) => q.id) }));
      setPreferences(interviewPreferences(JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "null")));
    } catch { /* General, typed practice works without browser storage. */ }
  }, [userId, applications, questions]);
  const available = { full: Boolean(general), applications: applications.map((app) => app.id), questions: questions.map((q) => q.id), questionApplications: Object.fromEntries(questions.flatMap((q) => q.applicationIds ? [[q.id, q.applicationIds]] : [])) };
  const fallback: PracticeContext = general || !questions[0] ? { kind: "full", applicationId: null } : { kind: "question", applicationId: null, questionId: questions[0].id };
  const fresh = canLaunchPractice(last, available) ? last : fallback;
  const featured = paused[0];
  const context = featured?.context ?? fresh;
  const card = context.applicationId ? cards.find((c) => c.applicationId === context.applicationId) : general;
  const application = applications.find((app) => app.id === context.applicationId);
  const label = application ? `${application.company} · ${application.role}` : context.kind === "question" && questions.find((q) => q.id === context.questionId)?.applicationIds ? "Shared company practice" : "General practice";
  const question = context.kind === "question" ? questions.find((q) => q.id === context.questionId)?.text : context.applicationId ? null : firstQuestion;
  function update(next: Partial<InterviewPreferences>) {
    const value = { ...preferences, ...next };
    setPreferences(value);
    try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(value)); setStorageError(false); } catch { setStorageError(true); }
  }
  return <div className={styles.landing} data-prep-chrome="">
    <section className={styles.startCard} aria-label="Start practice">
      <div><p className={ui.mono}>{context.kind === "question" ? "Single question" : "Full interview"}{featured ? " · In progress" : ""}</p><h1>{label}</h1><p className={ui.sub}>{context.kind === "full" ? `Up to ${Math.min(maxTopics, card?.topics ?? maxTopics)} topics · ` : "With follow-ups · "}{preferences.input === "voice" ? "Voice" : "Type"} answers</p>
        <div className={styles.startActions}>{canLaunchPractice(context, available) ? <Link className={ui.btn} data-primary="" href={launchHref(context, featured ? "resume" : "start", featured?.id)}>{featured ? "Resume interview" : "Start interview"}</Link> : <p className={ui.sub}>Practice is unavailable. Add a question below.</p>}<button type="button" className={ui.textBtn} aria-expanded={options} onClick={() => setOptions(!options)}>Options</button>{featured && canLaunchPractice(fresh, available) && <Link className={ui.textBtn} href={launchHref(fresh)}>Start fresh</Link>}</div>
      </div>
      {question && <div className={styles.startPreview}><p className={ui.sub}>{featured ? "Continue with" : "Starts with"}</p><b>{question}</b></div>}
      {options && <section className={styles.inlineOptions} aria-label="Interview options">
        <label>Your answers<select className={ui.input} value={preferences.input} onChange={(e) => update({ input: e.target.value as "type" | "voice" })}><option value="type">Type</option><option value="voice" disabled={!canListen}>Voice{canListen ? "" : " (unavailable)"}</option></select></label>
        <label>Interviewer style<select className={ui.input} value={preferences.tone} onChange={(e) => update({ tone: e.target.value as InterviewPreferences["tone"] })}>{TONES.map((tone) => <option key={tone} value={tone}>{tone[0].toUpperCase() + tone.slice(1)}</option>)}</select></label>
        <label className={ui.toggle}><input type="checkbox" checked={preferences.voice} onChange={(e) => update({ voice: e.target.checked })} />Interviewer speaks</label>
        {preferences.input === "voice" && <><label>Voice language<select className={ui.input} value={preferences.lang} onChange={(e) => update({ lang: e.target.value })}>{LANGS.map((lang) => <option key={lang.id} value={lang.id}>{lang.label}</option>)}</select></label><label className={ui.toggle}><input type="checkbox" checked={preferences.handsFree} onChange={(e) => update({ handsFree: e.target.checked })} />Hands-free</label><p className={ui.sub}>Use Voice in the room to allow the microphone. Transcription uses your browser’s speech service.</p></>}
        {storageError && <p role="status">Options could not be remembered on this browser. The interview will use your previously saved defaults.</p>}
      </section>}
    </section>
    <section aria-label="Your interviews"><div className={styles.roomHead}><h2>Your interviews</h2><Link className={ui.textBtn} href="/app/interview?prep=general&view=history">Past sessions</Link></div>
      {!cards.length ? <p className={ui.sub}>No roles yet. General practice and your own questions are ready below.</p> : <div className={styles.roleList}>{cards.map((c) => <article key={c.applicationId} className={styles.roleRow}><div><b>{c.company} · {c.role}</b><p className={ui.sub}>{c.round ?? "Based on the job"} · {Math.min(maxTopics, c.topics)} topics</p></div><div className={styles.rowActions}><Link className={ui.btn} href={launchHref({ kind: "full", applicationId: c.applicationId }, c.runningId ? "resume" : "start", c.runningId ?? undefined)}>{c.runningId ? "Resume" : "Start"}<span className={styles.srOnly}> {c.company} · {c.role}</span></Link><Link className={ui.textBtn} href={`/app/interview?${new URLSearchParams({ view: "prepare", prep: c.slug, application: c.applicationId! })}`}>Prepare<span className={styles.srOnly}> {c.company} · {c.role}</span></Link></div></article>)}</div>}
    </section>
    {paused.length > 0 && <details className={styles.pausedList}><summary>Paused sessions ({paused.length})</summary>{paused.map((p) => <p key={p.id}><Link className={ui.textBtn} href={launchHref(p.context, "resume", p.id)}>Resume {p.context.kind === "question" ? "question" : "full interview"} · {p.label}</Link></p>)}</details>}
    {unscoped.length > 0 && <details className={styles.pausedList}><summary>Older company sessions ({unscoped.length})</summary><p className={ui.sub}>These sessions have no recorded or active role and cannot be resumed safely. Choose a role above to start another interview. Saved answers have not been deleted.</p>{unscoped.map((s) => <LegacyDraft key={s.id} id={s.id} company={s.company} />)}</details>}
  </div>;
}

function LegacyDraft({ id, company }: { id: string; company: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  function read() {
    try { setDraft(sessionStorage.getItem(`interview:draft:${id}`) || "No unsent draft was kept in this browser."); }
    catch { setDraft("This browser could not read the saved draft."); }
  }
  return <article><p>{company} · role unavailable</p><button className={ui.textBtn} type="button" onClick={read}>View saved draft</button>{draft !== null && <p style={{ whiteSpace: "pre-wrap" }}>{draft}</p>}</article>;
}
