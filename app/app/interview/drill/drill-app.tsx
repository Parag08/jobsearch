"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { nextQuestion, type DrillQuestion, type LessonStage } from "@/lib/drill/plan";
import { DAILY_GOAL_XP, dayXp, XP_STAGE_BONUS, type DrillAttempt } from "@/lib/drill/progress";
import type { StageReview } from "@/lib/drill/review";
import { CHECK_LABELS, DRILL_STAGES, STAGES, type DrillStage } from "@/lib/drill/stages";
import type { DrillState } from "@/lib/services/drill";
import { Dictation } from "@/lib/drill/dictation";
import { LANGS, recognitionCtor, speak, stopSpeaking } from "../speech";
import { checkDrillAction, loadDrillAction, reviewStageAction } from "./actions";
import s from "./drill.module.css";

/**
 * The daily drill, phone first (docs/DRILL.md). Home is the day's path of four stages; a stage
 * opens a focus screen: question, big mic, the check (one fix), try again or continue. When a
 * stage's questions are all answered its feedback is shown before the next stage starts.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${pad(Math.floor(sec % 60))}`;
const LANG_KEY = "drill-lang";

type Screen =
  | { kind: "home" }
  | { kind: "question"; stage: DrillStage; question: DrillQuestion; result: DrillAttempt | null; progressNote: string }
  | { kind: "review"; stage: DrillStage; review: StageReview | null; error?: string };

export function DrillApp() {
  const [state, setState] = useState<DrillState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: "home" });
  const [lang, setLang] = useState("en-US");

  const load = useCallback(async () => {
    const r = await loadDrillAction(localDay());
    if ("error" in r) setError(r.error);
    else {
      setState(r);
      setError(null);
    }
    return "error" in r ? null : r;
  }, []);

  const newDay = useCallback(() => {
    setScreen({ kind: "home" });
    void load();
  }, [load]);

  // Back on the app after midnight (phone unlocked, tab refocused): start the new day's lesson,
  // unless a question is open - its check keeps the draft and says so.
  const screenKind = screen.kind;
  const day = state?.day;
  useEffect(() => {
    const onWake = () => {
      if (document.visibilityState === "visible" && day && localDay() !== day && screenKind !== "question") newDay();
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [day, screenKind, newDay]);

  useEffect(() => {
    void load();
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved && LANGS.some((l) => l.id === saved)) setLang(saved);
      else if (LANGS.some((l) => l.id === navigator.language)) setLang(navigator.language);
    } catch {
      /* private mode */
    }
  }, [load]);

  if (error) return <main className={s.page}><p className={s.error}>{error}</p></main>;
  if (!state) return <main className={s.page}><p className={s.muted}>Loading today's drill…</p></main>;

  const stageOf = (id: DrillStage) => state.lesson.stages.find((x) => x.stage === id)!;
  const todays = state.attempts.filter((a) => a.day === state.day);
  const completed = state.lesson.stages.filter((x) => x.complete).map((x) => x.stage);
  const xpToday = dayXp(todays, completed);

  const openStage = (id: DrillStage) => {
    if (localDay() !== state.day) return newDay();
    const st = stageOf(id);
    const q = nextQuestion(st);
    if (q) setScreen({ kind: "question", stage: id, question: q, result: null, progressNote: "" });
    else openReview(id);
  };

  const openReview = async (id: DrillStage) => {
    const saved = state.reviews.find((r) => r.stage === id) ?? null;
    setScreen({ kind: "review", stage: id, review: saved });
    if (saved) return;
    const r = await reviewStageAction(state.day, id);
    if ("error" in r) setScreen({ kind: "review", stage: id, review: null, error: r.error });
    else {
      setState((p) => (p ? { ...p, reviews: [...p.reviews.filter((x) => x.stage !== id), r] } : p));
      setScreen({ kind: "review", stage: id, review: r });
    }
  };

  /** After a check: keep the result on screen, and fold the answer into the local state. */
  const onChecked = (a: DrillAttempt, note: string) => {
    setState((p) => {
      if (!p) return p;
      const stages = p.lesson.stages.map((x) => {
        if (x.stage !== a.stage) return x;
        const answered = x.answered.includes(a.questionId) ? x.answered : [...x.answered, a.questionId];
        return { ...x, answered, complete: answered.length >= x.questions.length };
      });
      const current = stages.find((x) => !x.complete && x.questions.length)?.stage ?? null;
      return { ...p, attempts: [...p.attempts, a], lesson: { ...p.lesson, stages, current }, streak: { days: p.streak.doneToday ? p.streak.days : p.streak.days + 1, doneToday: true } };
    });
    setScreen((sc) => (sc.kind === "question" ? { ...sc, result: a, progressNote: note } : sc));
  };

  const onContinue = (id: DrillStage) => {
    const st = state.lesson.stages.find((x) => x.stage === id)!;
    const q = nextQuestion(st);
    if (q) setScreen({ kind: "question", stage: id, question: q, result: null, progressNote: "" });
    else void openReview(id);
  };

  if (screen.kind === "question") {
    const st = stageOf(screen.stage);
    return (
      <QuestionScreen
        key={`${screen.question.id}`}
        day={state.day}
        stage={st}
        question={screen.question}
        result={screen.result}
        progressNote={screen.progressNote}
        lang={lang}
        tries={todays.filter((a) => a.questionId === screen.question.id)}
        onChecked={onChecked}
        onRetry={() => setScreen({ ...screen, result: null, progressNote: "" })}
        onContinue={() => onContinue(screen.stage)}
        onClose={() => setScreen({ kind: "home" })}
        onNewDay={newDay}
      />
    );
  }

  if (screen.kind === "review") {
    const idx = DRILL_STAGES.indexOf(screen.stage);
    const next = state.lesson.stages.slice(idx + 1).find((x) => !x.complete && x.questions.length) ?? null;
    const stageTries = todays.filter((a) => a.stage === screen.stage);
    return (
      <ReviewScreen
        stage={screen.stage}
        review={screen.review}
        error={screen.error}
        tries={stageTries}
        next={next?.stage ?? null}
        lessonDone={state.lesson.current === null}
        xpToday={xpToday}
        streak={state.streak.days}
        onNext={() => (next ? openStage(next.stage) : setScreen({ kind: "home" }))}
        onHome={() => setScreen({ kind: "home" })}
      />
    );
  }

  return (
    <main className={s.page}>
      <header className={s.top}>
        <Link href="/app/interview" className={s.back} aria-label="Back to Interview">‹ Interview</Link>
        <div className={s.stats}>
          <span className={s.streak} title="Days in a row">🔥 {state.streak.days}</span>
          <span className={s.xp} title="XP today">⚡ {xpToday} XP</span>
        </div>
      </header>

      <section className={s.goal} aria-label="Today's goal">
        <div className={s.goalHead}>
          <b>Daily goal</b>
          <span>{Math.min(xpToday, DAILY_GOAL_XP)} / {DAILY_GOAL_XP} XP</span>
        </div>
        <div className={s.bar}><i style={{ width: `${Math.min(100, (xpToday / DAILY_GOAL_XP) * 100)}%` }} /></div>
        <ol className={s.week} aria-label="Last seven days">
          {state.week.map((d) => (
            <li key={d.day} data-on={d.xp > 0 ? "" : undefined} data-today={d.day === state.day ? "" : undefined}>
              <span>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "narrow" })}</span>
              <i aria-label={d.xp ? `${d.xp} XP` : "no practice"}>{d.xp > 0 ? "✓" : ""}</i>
            </li>
          ))}
        </ol>
      </section>

      <ol className={s.path} aria-label="Today's lesson">
        {state.lesson.stages.map((st, i) => {
          const spec = STAGES[st.stage];
          const isCurrent = state.lesson.current === st.stage;
          const empty = st.questions.length === 0;
          const status = st.complete ? "done" : isCurrent ? "current" : "locked";
          return (
            <li key={st.stage} className={s.node} data-status={status} style={{ ["--offset" as string]: `${[0, 18, -18, 0][i]}px` }}>
              <button
                className={s.bubble}
                onClick={() => (st.complete ? void openReview(st.stage) : openStage(st.stage))}
                disabled={empty || status === "locked"}
                aria-label={`${spec.name}: ${st.complete ? "done, see feedback" : `${st.answered.length} of ${st.questions.length}`}`}
              >
                {st.complete ? "✓" : i + 1}
              </button>
              <div className={s.nodeText}>
                <b>{spec.name}</b>
                <span>{spec.goal}</span>
                <span className={s.muted}>{empty ? "No questions yet" : st.complete ? "Done · tap for feedback" : `${st.answered.length} of ${st.questions.length} · ${spec.seconds[0]}–${spec.seconds[1]}s answers`}</span>
                {isCurrent && (
                  <button className={s.primary} onClick={() => openStage(st.stage)}>
                    {st.answered.length ? "Continue" : "Start"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {state.lesson.current === null && (
        <p className={s.doneLine}>Today's lesson is done. Come back tomorrow to keep your {state.streak.days}-day streak.</p>
      )}

      <section className={s.card} aria-labelledby="skills-h">
        <h2 id="skills-h">Your skills</h2>
        <ul className={s.skills}>
          {state.progress.map((p) => {
            const trend = p.recent !== null && p.before !== null ? Math.round((p.recent - p.before) * 10) / 10 : null;
            return (
              <li key={p.stage}>
                <div className={s.skillHead}>
                  <b>{STAGES[p.stage].name}</b>
                  <span className={s.level}>Level {p.level.level}</span>
                </div>
                <div className={s.bar} data-thin=""><i style={{ width: p.level.span ? `${(p.level.into / p.level.span) * 100}%` : "100%" }} /></div>
                <span className={s.muted}>
                  {p.level.span ? `${p.level.into}/${p.level.span} XP to level ${p.level.level + 1}` : "Top level"}
                  {" · "}
                  {p.mastered}/{p.total} questions at 4+
                  {p.recent !== null ? ` · avg ${p.recent}/5` : ""}
                  {trend ? <span data-trend={trend > 0 ? "up" : "down"}> {trend > 0 ? "▲" : "▼"} {Math.abs(trend)}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {state.usingStarters && (
        <p className={s.note}>Some stages use starter questions. Add your own on the Questions tab with the tag <code>drill:headline</code>, <code>drill:probe</code>, <code>drill:story</code> or <code>drill:scenario</code>, or ask your agent to, and they replace that stage's starters.</p>
      )}
      {!state.aiReady && <p className={s.error}>No AI provider is set up, so answers can't be checked.</p>}

      <label className={s.lang}>
        Speech accent
        <select value={lang} onChange={(e) => { setLang(e.target.value); try { localStorage.setItem(LANG_KEY, e.target.value); } catch { /* optional */ } }}>
          {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </label>
    </main>
  );
}

// ---- one question ---------------------------------------------------------------------

function QuestionScreen(props: {
  day: string;
  stage: LessonStage;
  question: DrillQuestion;
  result: DrillAttempt | null;
  progressNote: string;
  lang: string;
  tries: DrillAttempt[];
  onChecked: (a: DrillAttempt, note: string) => void;
  onRetry: () => void;
  onContinue: () => void;
  onClose: () => void;
  onNewDay: () => void;
}) {
  const { stage, question, result, lang } = props;
  const spec = STAGES[stage.stage];
  const [recording, setRecording] = useState(false);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [canListen, setCanListen] = useState(true);
  const [rolledOver, setRolledOver] = useState(false);
  const dict = useRef<Dictation | null>(null);
  const started = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setCanListen(recognitionCtor() !== null);
    return () => {
      dict.current?.cancel();
      if (tick.current) clearInterval(tick.current);
      stopSpeaking();
    };
  }, []);

  // A retry starts from an empty answer, not the last one.
  useEffect(() => {
    if (!result) setText("");
  }, [result]);

  const answered = props.stage.answered.length + (result && !props.stage.answered.includes(question.id) ? 1 : 0);
  const pct = Math.min(100, (answered / Math.max(1, stage.questions.length)) * 100);
  const lastTry = props.tries[props.tries.length - 1] ?? null;

  const startRec = () => {
    const Ctor = recognitionCtor();
    if (!Ctor) return setTyping(true);
    stopSpeaking();
    setErr(null);
    setText("");
    setInterim("");
    started.current = Date.now();
    setElapsed(0);
    tick.current = setInterval(() => setElapsed((Date.now() - started.current) / 1000), 250);
    const d = new Dictation(
      Ctor,
      lang,
      (finalText, now) => {
        setText(finalText);
        setInterim(now);
      },
      () => setErr("The microphone is blocked. Allow it for this site, or type your answer."),
    );
    dict.current = d;
    try {
      d.start();
      setRecording(true);
    } catch {
      setTyping(true);
    }
  };

  const check = async (answer: string, seconds: number | null) => {
    if (answer.trim().split(/\s+/).length < 2) return setErr("I didn't catch enough. Try again, or type it.");
    // A lesson left open overnight belongs to yesterday: never file today's answer under it.
    if (localDay() !== props.day) {
      setText(answer);
      setTyping(true);
      setRolledOver(true);
      return setErr("It's a new day, so this lesson has closed. Your answer is kept below: copy it if you want it, then start today's lesson.");
    }
    setChecking(true);
    setErr(null);
    const r = await checkDrillAction({ day: props.day, questionId: question.id, transcript: answer, seconds });
    setChecking(false);
    if ("error" in r) return setErr(r.error);
    props.onChecked(r.attempt, r.progressNote);
  };

  const done = async () => {
    // The tap ends the timing; the text waits for the recognizer's last words.
    const secs = Math.round((Date.now() - started.current) / 1000);
    if (tick.current) clearInterval(tick.current);
    setRecording(false);
    setChecking(true);
    const all = (await dict.current?.finish()) ?? text;
    dict.current = null;
    setText(all);
    setInterim("");
    setChecking(false);
    void check(all, secs);
  };

  const [lo, hi] = spec.seconds;
  const band = elapsed < lo ? "early" : elapsed <= hi ? "on" : "over";

  return (
    <div className={s.focus} role="dialog" aria-modal="true" aria-label={`${spec.name} question`}>
      <header className={s.focusTop}>
        <button className={s.close} onClick={props.onClose} aria-label="Close and go back to the path">✕</button>
        <div className={s.bar} aria-label={`${answered} of ${stage.questions.length} answered`}><i style={{ width: `${pct}%` }} /></div>
      </header>

      <div className={s.qBody}>
        <p className={s.kicker}>{spec.name}{lastTry && !result ? ` · try ${props.tries.length + 1}` : ""}</p>
        <h1 className={s.question}>{question.text}</h1>
        <p className={s.template}>{spec.template}</p>
        {!result && lastTry && <p className={s.fixHint}><b>Your fix:</b> {lastTry.fix}</p>}
        {!result && !recording && !checking && (
          <button className={s.ghost} onClick={() => void speak(question.text, lang)}>🔊 Hear the question</button>
        )}

        {(recording || (typing && !result)) && (
          <div className={s.answerBox}>
            {recording ? (
              <>
                <div className={s.timer} data-band={band}>
                  <span>{clock(elapsed)}</span>
                  <span>target {lo}–{hi}s</span>
                </div>
                <p className={s.liveText}>{text} <span className={s.muted}>{interim}</span>{!text && !interim ? <span className={s.muted}>Listening… speak now.</span> : null}</p>
              </>
            ) : (
              <textarea
                className={s.textarea}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type your answer, or use your keyboard's mic."
                rows={6}
                autoFocus
              />
            )}
          </div>
        )}
        {checking && <p className={s.checking}>Checking your answer…</p>}
        {err && <p className={s.error}>{err}</p>}
      </div>

      {!result ? (
        <footer className={s.focusFoot}>
          {rolledOver ? (
            <button className={s.primary} onClick={props.onNewDay}>Start today's lesson</button>
          ) : typing ? (
            <>
              <button className={s.primary} disabled={checking} onClick={() => void check(text, null)}>Check</button>
              {canListen && <button className={s.link} onClick={() => { setTyping(false); setText(""); }}>Use the mic instead</button>}
            </>
          ) : recording ? (
            <button className={s.micBtn} data-on="" onClick={() => void done()} aria-label="Done, check my answer">■<span>Done</span></button>
          ) : (
            <>
              <button className={s.micBtn} disabled={checking} onClick={startRec} aria-label="Start answering">🎤<span>{checking ? "…" : "Tap and answer"}</span></button>
              <button className={s.link} onClick={() => setTyping(true)}>Type instead</button>
            </>
          )}
        </footer>
      ) : (
        <ResultSheet result={result} stage={stage.stage} modelAnswer={question.modelAnswer} progressNote={props.progressNote} onRetry={props.onRetry} onContinue={props.onContinue} />
      )}
    </div>
  );
}

function ResultSheet({ result, stage, modelAnswer, progressNote, onRetry, onContinue }: { result: DrillAttempt; stage: DrillStage; modelAnswer: string | null; progressNote: string; onRetry: () => void; onContinue: () => void }) {
  const tone = result.score >= 4 ? "good" : result.score === 3 ? "ok" : "low";
  const title = result.score >= 4 ? "Clear answer!" : result.score === 3 ? "Nearly there" : "Let's tighten it";
  const [lo, hi] = STAGES[stage].seconds;
  return (
    <section className={s.sheet} data-tone={tone} aria-live="polite">
      <div className={s.sheetHead}>
        <h2>{title}</h2>
        <span className={s.score}>{result.score}/5</span>
        <span className={s.xpChip}>+{result.xp} XP</span>
      </div>
      {progressNote && <p className={s.progressNote}>{progressNote}</p>}
      <p className={s.fix}><b>One fix:</b> {result.fix}</p>
      <ul className={s.checks}>
        {result.checks.map((c) => (
          <li key={c.key} data-pass={c.pass ? "" : undefined}>
            <span aria-hidden>{c.pass ? "✓" : "✗"}</span>
            <div>
              <b>{CHECK_LABELS[c.key]}</b>
              {c.note && <small>{c.note}</small>}
            </div>
          </li>
        ))}
      </ul>
      <p className={s.muted}>
        {result.seconds !== null ? `${result.seconds}s (target ${lo}–${hi}s) · ` : ""}
        {result.words} words · {result.fillers} filler{result.fillers === 1 ? "" : "s"}
      </p>
      {result.rewrite && (
        <details className={s.more}>
          <summary>Your answer, restructured</summary>
          <p>{result.rewrite}</p>
        </details>
      )}
      {modelAnswer && (
        <details className={s.more}>
          <summary>Your model answer</summary>
          <p>{modelAnswer}</p>
        </details>
      )}
      <details className={s.more}>
        <summary>What you said</summary>
        <p>{result.transcript}</p>
      </details>
      <div className={s.sheetActions}>
        <button className={result.score < 4 ? s.primary : s.secondary} onClick={onRetry}>Try again with the fix</button>
        <button className={result.score < 4 ? s.secondary : s.primary} onClick={onContinue}>Continue</button>
      </div>
    </section>
  );
}

// ---- stage feedback -------------------------------------------------------------------

function ReviewScreen(props: {
  stage: DrillStage;
  review: StageReview | null;
  error?: string;
  tries: DrillAttempt[];
  next: DrillStage | null;
  lessonDone: boolean;
  xpToday: number;
  streak: number;
  onNext: () => void;
  onHome: () => void;
}) {
  const { review } = props;
  const spec = STAGES[props.stage];
  const stageXp = props.tries.reduce((t, a) => t + a.xp, 0) + XP_STAGE_BONUS;
  return (
    <div className={s.focus} role="dialog" aria-modal="true" aria-label={`${spec.name} feedback`}>
      <header className={s.focusTop}>
        <button className={s.close} onClick={props.onHome} aria-label="Back to the path">✕</button>
      </header>
      <div className={s.qBody}>
        <p className={s.kicker}>{props.lessonDone && !props.next ? "Lesson complete" : "Stage complete"}</p>
        <h1 className={s.question}>{spec.name} done 🎉</h1>
        <div className={s.tiles}>
          <div><b>+{stageXp}</b><span>XP</span></div>
          <div><b>{review ? review.average : "…"}</b><span>avg /5</span></div>
          <div><b>{review ? `${review.redosImproved}/${review.redos}` : "…"}</b><span>redos better</span></div>
        </div>
        {props.error && <p className={s.error}>{props.error}</p>}
        {!review && !props.error && <p className={s.checking}>Writing your feedback…</p>}
        {review && (
          <div className={s.feedback}>
            <div data-kind="well"><b>What went well</b><p>{review.wentWell}</p></div>
            <div data-kind="pattern"><b>The pattern</b><p>{review.pattern}</p></div>
            <div data-kind="focus"><b>{props.next ? `Focus for ${STAGES[props.next].name}` : "Focus for tomorrow"}</b><p>{review.focus}</p></div>
          </div>
        )}
        <details className={s.more}>
          <summary>Your answers in this stage</summary>
          <ul className={s.answerList}>
            {props.tries.map((a) => (
              <li key={a.id}><b>{a.score}/5</b> {a.question}{a.attempt > 1 ? ` (try ${a.attempt})` : ""}<small>Fix: {a.fix}</small></li>
            ))}
          </ul>
        </details>
        {props.lessonDone && !props.next && (
          <p className={s.doneLine}>⚡ {props.xpToday} XP today · 🔥 {props.streak}-day streak</p>
        )}
      </div>
      <footer className={s.focusFoot}>
        <button className={s.primary} onClick={props.onNext}>{props.next ? `Next: ${STAGES[props.next].name}` : "Back to today's path"}</button>
      </footer>
    </div>
  );
}
