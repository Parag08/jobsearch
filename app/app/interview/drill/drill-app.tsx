"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { buildQuickMix, nextQuestion, type DrillQuestion, type LessonStage, type MixItem, type MixSize } from "@/lib/drill/plan";
import { DAILY_GOAL_XP, dayXp, XP_STAGE_BONUS, type DrillAttempt } from "@/lib/drill/progress";
import type { StageReview } from "@/lib/drill/review";
import { CHECK_LABELS, DRILL_STAGES, STAGES, type DrillStage } from "@/lib/drill/stages";
import { DRILL_TRACKS, isDrillTrack, templateFor, TRACKS, type DrillTrack } from "@/lib/drill/tracks";
import type { DrillState } from "@/lib/services/drill";
import { Dictation } from "@/lib/drill/dictation";
import { LANGS, recognitionCtor, speak, stopSpeaking } from "../speech";
import { checkDrillAction, loadDrillAction, reviewStageAction } from "./actions";
import s from "./drill.module.css";

/**
 * The daily drill: flexible speaking practice (docs/DRILL.md).
 * Supports persona tracks, role-scoped prep, Quick/Standard/Full mixed sessions,
 * unlocked stage cards, Coached vs Interview mode, live pacing bar, and TTS shadowing.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${pad(Math.floor(sec % 60))}`;
const LANG_KEY = "drill-lang";
const TRACK_KEY = "drill-track";
const COACH_KEY = "drill-coached";
const SIZE_KEY = "drill-mix-size";

const MIX_OPTIONS: { size: MixSize; label: string; mins: string }[] = [
  { size: 3, label: "3 reps", mins: "~2 min" },
  { size: 5, label: "5 reps", mins: "~4 min" },
  { size: 10, label: "10 reps", mins: "~8 min" },
];

type Screen =
  | { kind: "home" }
  | {
      kind: "question";
      mode: "stage";
      stage: DrillStage;
      question: DrillQuestion;
      result: DrillAttempt | null;
      progressNote: string;
    }
  | {
      kind: "question";
      mode: "mix";
      queue: MixItem[];
      index: number;
      stage: DrillStage;
      question: DrillQuestion;
      result: DrillAttempt | null;
      progressNote: string;
      sessionAttempts: DrillAttempt[];
    }
  | { kind: "review"; stage: DrillStage; review: StageReview | null; error?: string }
  | { kind: "mix-done"; queue: MixItem[]; sessionAttempts: DrillAttempt[] };

export function DrillApp() {
  const [state, setState] = useState<DrillState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: "home" });
  const [lang, setLang] = useState("en-US");
  const [track, setTrack] = useState<DrillTrack>("general");
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const [mixSize, setMixSize] = useState<MixSize>(5);
  const [coached, setCoached] = useState(true);

  const load = useCallback(async (opts?: { track?: DrillTrack; applicationId?: string | null }) => {
    setLoading(true);
    const r = await loadDrillAction(localDay(), opts);
    setLoading(false);
    if ("error" in r) setError(r.error);
    else {
      setState(r);
      setError(null);
    }
    return "error" in r ? null : r;
  }, []);

  const newDay = useCallback(() => {
    setScreen({ kind: "home" });
    void load({ track, applicationId });
  }, [load, track, applicationId]);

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
    let initialTrack: DrillTrack = "general";
    let initialApp: string | null = null;
    let initialSize: MixSize = 5;
    let autoStage: DrillStage | null = null;
    let autoStartMix = false;

    try {
      const savedLang = localStorage.getItem(LANG_KEY);
      if (savedLang && LANGS.some((l) => l.id === savedLang)) setLang(savedLang);
      else if (LANGS.some((l) => l.id === navigator.language)) setLang(navigator.language);

      const savedTrack = localStorage.getItem(TRACK_KEY);
      if (isDrillTrack(savedTrack)) initialTrack = savedTrack;

      const savedCoach = localStorage.getItem(COACH_KEY);
      if (savedCoach === "0") setCoached(false);

      const savedSize = Number(localStorage.getItem(SIZE_KEY));
      if (savedSize === 3 || savedSize === 5 || savedSize === 10) initialSize = savedSize;

      const sp = new URLSearchParams(window.location.search);
      const qTrack = sp.get("track");
      if (isDrillTrack(qTrack)) initialTrack = qTrack;
      const qApp = sp.get("application");
      if (qApp) initialApp = qApp;
      const qSize = Number(sp.get("size"));
      if (qSize === 3 || qSize === 5 || qSize === 10) initialSize = qSize;
      const qStage = sp.get("stage");
      if (qStage && (DRILL_STAGES as readonly string[]).includes(qStage)) autoStage = qStage as DrillStage;
      if (sp.get("start") === "mix") autoStartMix = true;
    } catch {
      /* private mode */
    }

    setTrack(initialTrack);
    setApplicationId(initialApp);
    setMixSize(initialSize);

    void load({ track: initialTrack, applicationId: initialApp }).then((loaded) => {
      if (!loaded) return;
      if (autoStartMix) {
        const queue = buildQuickMix(loaded.lesson, initialSize);
        if (queue.length) {
          setScreen({
            kind: "question",
            mode: "mix",
            queue,
            index: 0,
            stage: queue[0].stage,
            question: queue[0].question,
            result: null,
            progressNote: "",
            sessionAttempts: [],
          });
        }
      } else if (autoStage) {
        const st = loaded.lesson.stages.find((x) => x.stage === autoStage);
        const q = st ? nextQuestion(st) ?? st.questions[0] : null;
        if (q) setScreen({ kind: "question", mode: "stage", stage: autoStage, question: q, result: null, progressNote: "" });
      }
    });
  }, [load]);

  const changeTrack = (nextTrack: DrillTrack) => {
    setTrack(nextTrack);
    try {
      localStorage.setItem(TRACK_KEY, nextTrack);
    } catch {
      /* optional */
    }
    void load({ track: nextTrack, applicationId });
  };

  const changeApplication = (nextApp: string | null) => {
    setApplicationId(nextApp);
    void load({ track, applicationId: nextApp });
  };

  const changeMixSize = (nextSize: MixSize) => {
    setMixSize(nextSize);
    try {
      localStorage.setItem(SIZE_KEY, String(nextSize));
    } catch {
      /* optional */
    }
  };

  const toggleCoached = () => {
    setCoached((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COACH_KEY, next ? "1" : "0");
      } catch {
        /* optional */
      }
      return next;
    });
  };

  if (error) return <main className={s.page}><p className={s.error}>{error}</p></main>;
  if (!state) return <main className={s.page}><p className={s.muted}>Loading today&apos;s drill…</p></main>;

  const stageOf = (id: DrillStage) => state.lesson.stages.find((x) => x.stage === id)!;
  const todays = state.attempts.filter((a) => a.day === state.day);
  const completed = state.lesson.stages.filter((x) => x.complete).map((x) => x.stage);
  const xpToday = dayXp(todays, completed);
  const totalQuestions = state.lesson.stages.reduce((acc, st) => acc + st.questions.length, 0);
  const totalAnswered = state.lesson.stages.reduce((acc, st) => acc + st.answered.length, 0);
  const activeApp = state.applications.find((a) => a.id === state.applicationId) ?? null;

  const openStage = (id: DrillStage, forcePractice = false) => {
    if (localDay() !== state.day) return newDay();
    const st = stageOf(id);
    const q = nextQuestion(st) ?? (forcePractice ? st.questions[0] ?? null : null);
    if (q) setScreen({ kind: "question", mode: "stage", stage: id, question: q, result: null, progressNote: "" });
    else void openReview(id);
  };

  const startMix = () => {
    if (localDay() !== state.day) return newDay();
    const queue = buildQuickMix(state.lesson, mixSize);
    if (!queue.length) return;
    setScreen({
      kind: "question",
      mode: "mix",
      queue,
      index: 0,
      stage: queue[0].stage,
      question: queue[0].question,
      result: null,
      progressNote: "",
      sessionAttempts: [],
    });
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

  /** After a check: keep the result on screen, and fold the answer into local state. */
  const onChecked = (a: DrillAttempt, note: string) => {
    setState((p) => {
      if (!p) return p;
      const stages = p.lesson.stages.map((x) => {
        if (x.stage !== a.stage) return x;
        const answered = x.answered.includes(a.questionId) ? x.answered : [...x.answered, a.questionId];
        return { ...x, answered, complete: answered.length >= x.questions.length };
      });
      const current = stages.find((x) => !x.complete && x.questions.length)?.stage ?? null;
      return {
        ...p,
        attempts: [...p.attempts, a],
        lesson: { ...p.lesson, stages, current },
        streak: { days: p.streak.doneToday ? p.streak.days : p.streak.days + 1, doneToday: true },
      };
    });
    setScreen((sc) => {
      if (sc.kind !== "question") return sc;
      if (sc.mode === "mix") {
        return { ...sc, result: a, progressNote: note, sessionAttempts: [...sc.sessionAttempts, a] };
      }
      return { ...sc, result: a, progressNote: note };
    });
  };

  const onContinue = () => {
    if (screen.kind !== "question") return;
    if (screen.mode === "mix") {
      const nextIdx = screen.index + 1;
      if (nextIdx < screen.queue.length) {
        const nextItem = screen.queue[nextIdx];
        setScreen({
          ...screen,
          index: nextIdx,
          stage: nextItem.stage,
          question: nextItem.question,
          result: null,
          progressNote: "",
        });
      } else {
        setScreen({ kind: "mix-done", queue: screen.queue, sessionAttempts: screen.sessionAttempts });
      }
      return;
    }
    const st = state.lesson.stages.find((x) => x.stage === screen.stage)!;
    const q = nextQuestion(st);
    if (q) setScreen({ kind: "question", mode: "stage", stage: screen.stage, question: q, result: null, progressNote: "" });
    else void openReview(screen.stage);
  };

  if (screen.kind === "question") {
    const st = stageOf(screen.stage);
    const totalSteps = screen.mode === "mix" ? screen.queue.length : st.questions.length;
    const doneSteps =
      screen.mode === "mix"
        ? screen.index + (screen.result ? 1 : 0)
        : st.answered.length + (screen.result && !st.answered.includes(screen.question.id) ? 1 : 0);
    return (
      <QuestionScreen
        key={`${screen.mode}-${screen.question.id}-${screen.mode === "mix" ? screen.index : 0}`}
        day={state.day}
        track={state.track}
        applicationId={state.applicationId}
        stage={st}
        question={screen.question}
        result={screen.result}
        progressNote={screen.progressNote}
        lang={lang}
        coached={coached}
        onToggleCoached={toggleCoached}
        totalSteps={totalSteps}
        doneSteps={doneSteps}
        stepLabel={screen.mode === "mix" ? `Mix ${screen.index + 1}/${screen.queue.length}` : undefined}
        tries={todays.filter((a) => a.questionId === screen.question.id)}
        aiReady={state.aiReady}
        onChecked={onChecked}
        onRetry={() => setScreen({ ...screen, result: null, progressNote: "" })}
        onContinue={onContinue}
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

  if (screen.kind === "mix-done") {
    return (
      <MixSummaryScreen
        queue={screen.queue}
        attempts={screen.sessionAttempts}
        xpToday={xpToday}
        streak={state.streak.days}
        onAnother={startMix}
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

      {!state.aiReady && (
        <div className={s.alertBanner} role="alert">
          <b>AI evaluation is off</b>
          <span>No AI provider is configured yet, so answers can&apos;t be checked. Add a provider key in Settings to enable scoring.</span>
        </div>
      )}

      <section className={s.hero} aria-label="Today's drill">
        <div className={s.heroTop}>
          <div>
            <p className={s.eyebrow}>Daily speaking drill</p>
            <h1 className={s.title}>
              {activeApp ? `Prep for ${activeApp.company}` : TRACKS[state.track].name}
            </h1>
            <p className={s.subtitle}>
              {activeApp
                ? `${activeApp.role} · ${activeApp.questionCount ? `${activeApp.questionCount} role questions mixed in` : "using track prompts until role questions are added"}`
                : TRACKS[state.track].tagline}
            </p>
          </div>
          <div className={s.goalBadge} aria-label={`Daily goal ${Math.min(xpToday, DAILY_GOAL_XP)} of ${DAILY_GOAL_XP} XP`}>
            <b>{Math.min(xpToday, DAILY_GOAL_XP)}</b>
            <span>/ {DAILY_GOAL_XP} XP</span>
          </div>
        </div>

        <div className={s.bar}><i style={{ width: `${Math.min(100, (xpToday / DAILY_GOAL_XP) * 100)}%` }} /></div>

        <div className={s.heroControls}>
          <div className={s.mixPicker} role="group" aria-label="Session length">
            {MIX_OPTIONS.map((opt) => (
              <button
                key={opt.size}
                type="button"
                className={s.pill}
                aria-pressed={mixSize === opt.size}
                onClick={() => changeMixSize(opt.size)}
              >
                <b>{opt.label}</b>
                <span>{opt.mins}</span>
              </button>
            ))}
          </div>
          <button type="button" className={s.primary} onClick={startMix} disabled={loading || totalQuestions === 0}>
            {totalAnswered === 0
              ? `Start ${mixSize}-rep mix`
              : totalAnswered < totalQuestions
                ? `Continue (${mixSize}-rep mix)`
                : `Drill another ${mixSize}-rep mix`}
          </button>
        </div>

        <ol className={s.week} aria-label="Last seven days">
          {state.week.map((d) => (
            <li key={d.day} data-on={d.xp > 0 ? "" : undefined} data-today={d.day === state.day ? "" : undefined}>
              <span>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "narrow" })}</span>
              <i aria-label={d.xp ? `${d.xp} XP` : "no practice"}>{d.xp > 0 ? "✓" : ""}</i>
            </li>
          ))}
        </ol>
      </section>

      <section className={s.contextBar} aria-label="Personalize your drill">
        <label className={s.selectField}>
          <span>Track</span>
          <select value={track} onChange={(e) => changeTrack(e.target.value as DrillTrack)} disabled={loading}>
            {DRILL_TRACKS.map((id) => (
              <option key={id} value={id}>{TRACKS[id].name}</option>
            ))}
          </select>
        </label>

        {state.applications.length > 0 && (
          <label className={s.selectField}>
            <span>Role focus</span>
            <select value={applicationId ?? ""} onChange={(e) => changeApplication(e.target.value || null)} disabled={loading}>
              <option value="">General practice</option>
              {state.applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.company} · {a.role}{a.questionCount ? ` (${a.questionCount} Qs)` : ""}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className={s.selectField}>
          <span>Speech accent</span>
          <select
            value={lang}
            onChange={(e) => {
              setLang(e.target.value);
              try {
                localStorage.setItem(LANG_KEY, e.target.value);
              } catch {
                /* optional */
              }
            }}
          >
            {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
      </section>

      <section aria-labelledby="stages-h">
        <div className={s.sectionHead}>
          <h2 id="stages-h">Or focus on one skill</h2>
          <span className={s.muted}>{totalAnswered}/{totalQuestions} answered today · all stages open</span>
        </div>
        <div className={s.stageGrid}>
          {state.lesson.stages.map((st) => {
            const spec = STAGES[st.stage];
            const prog = state.progress.find((p) => p.stage === st.stage);
            const trend = prog && prog.recent !== null && prog.before !== null ? Math.round((prog.recent - prog.before) * 10) / 10 : null;
            const empty = st.questions.length === 0;
            return (
              <article key={st.stage} className={s.stageCard} data-done={st.complete ? "" : undefined}>
                <div className={s.stageTop}>
                  <b>{spec.name}</b>
                  <span className={s.stageBadge} data-done={st.complete ? "" : undefined}>
                    {st.complete ? "Done ✓" : `${st.answered.length}/${st.questions.length}`}
                  </span>
                </div>
                <p className={s.stageGoal}>{spec.goal}</p>
                <p className={s.muted}>Target {spec.seconds[0]}–{spec.seconds[1]}s</p>
                {prog && (
                  <div className={s.stageSkill}>
                    <div className={s.skillMeta}>
                      <span className={s.level}>Lvl {prog.level.level}</span>
                      <span className={s.muted}>
                        {prog.mastered}/{prog.total} at 4+
                        {prog.recent !== null ? ` · avg ${prog.recent}/5` : ""}
                        {trend ? <span data-trend={trend > 0 ? "up" : "down"}> {trend > 0 ? "▲" : "▼"}{Math.abs(trend)}</span> : null}
                      </span>
                    </div>
                    <div className={s.bar} data-thin="">
                      <i style={{ width: prog.level.span ? `${(prog.level.into / prog.level.span) * 100}%` : "100%" }} />
                    </div>
                  </div>
                )}
                <div className={s.stageActions}>
                  <button
                    type="button"
                    className={st.complete ? s.secondaryBtn : s.stageBtn}
                    disabled={empty || loading}
                    onClick={() => (st.complete ? void openReview(st.stage) : openStage(st.stage))}
                  >
                    {empty ? "No questions" : st.complete ? "Stage feedback" : st.answered.length ? "Continue" : "Practice"}
                  </button>
                  {st.complete && !empty && (
                    <button type="button" className={s.textAction} onClick={() => openStage(st.stage, true)}>
                      Redo
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {state.lesson.current === null && (
        <p className={s.doneLine}>Today&apos;s full lesson is done. Keep your {state.streak.days}-day streak going tomorrow.</p>
      )}

      {state.usingStarters && (
        <p className={s.note}>
          Using {TRACKS[state.track].name} starter prompts for stages without custom questions. Add your own on the{" "}
          <Link href="/app/interview">Questions tab</Link> with tags <code>drill:headline</code>, <code>drill:probe</code>, <code>drill:story</code>, or <code>drill:scenario</code>, or pick a role above.
        </p>
      )}
    </main>
  );
}

// ---- one question ---------------------------------------------------------------------

function QuestionScreen(props: {
  day: string;
  track: DrillTrack;
  applicationId: string | null;
  stage: LessonStage;
  question: DrillQuestion;
  result: DrillAttempt | null;
  progressNote: string;
  lang: string;
  coached: boolean;
  onToggleCoached: () => void;
  totalSteps: number;
  doneSteps: number;
  stepLabel?: string;
  tries: DrillAttempt[];
  aiReady: boolean;
  onChecked: (a: DrillAttempt, note: string) => void;
  onRetry: () => void;
  onContinue: () => void;
  onClose: () => void;
  onNewDay: () => void;
}) {
  const { stage, question, result, lang, track } = props;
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

  const lastTry = props.tries[props.tries.length - 1] ?? null;
  const prevScore = props.tries.length >= 2 ? props.tries[props.tries.length - 2]?.score ?? null : null;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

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
    if (answer.trim().split(/\s+/).length < 2) return setErr("Say or type at least two words before checking.");
    // A lesson left open overnight belongs to yesterday: never file today's answer under it.
    if (localDay() !== props.day) {
      setText(answer);
      setTyping(true);
      setRolledOver(true);
      return setErr("It's a new day, so this lesson has closed. Your answer is kept below: copy it if you want it, then start today's lesson.");
    }
    setChecking(true);
    setErr(null);
    const r = await checkDrillAction({
      day: props.day,
      questionId: question.id,
      transcript: answer,
      seconds,
      track,
      applicationId: props.applicationId,
    });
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
  const maxBar = hi * 1.35;
  const band = elapsed < lo ? "early" : elapsed <= hi ? "on" : "over";
  const bandLabel = band === "early" ? "Keep going" : band === "on" ? "Sweet spot" : "Wrap up";
  const pacePct = Math.min(100, (elapsed / maxBar) * 100);
  const sweetLeft = (lo / maxBar) * 100;
  const sweetWidth = ((hi - lo) / maxBar) * 100;

  return (
    <div className={s.focusBackdrop}>
      <div className={s.focus} role="dialog" aria-modal="true" aria-label={`${spec.name} question`}>
        <header className={s.focusTop}>
          <button type="button" className={s.close} onClick={props.onClose} aria-label="Close and go back">✕</button>
          <div className={s.segments} aria-label={`${props.doneSteps} of ${props.totalSteps} answered`}>
            {Array.from({ length: Math.max(1, props.totalSteps) }, (_, idx) => (
              <span key={idx} data-done={idx < props.doneSteps ? "" : undefined} />
            ))}
          </div>
          <button
            type="button"
            className={s.modePill}
            aria-pressed={!props.coached}
            onClick={props.onToggleCoached}
            title={props.coached ? "Hide structure hints for Interview mode" : "Show structure hints (Coached mode)"}
          >
            {props.coached ? "Coached" : "Interview"}
          </button>
        </header>

        <div className={s.qBody}>
          <div className={s.kickerRow}>
            <p className={s.kicker}>
              {props.stepLabel ? `${props.stepLabel} · ` : ""}
              {spec.name}
              {lastTry && !result ? ` · try ${props.tries.length + 1}` : ""}
            </p>
            {question.source === "role" && <span className={s.sourceChip}>Role Q</span>}
            {question.source === "mine" && <span className={s.sourceChip}>Your Q</span>}
          </div>

          <h1 className={s.question}>{question.text}</h1>

          {props.coached && <p className={s.template}>{templateFor(stage.stage, track)}</p>}
          {!result && lastTry && <p className={s.fixHint}><b>Your fix:</b> {lastTry.fix}</p>}
          {!props.aiReady && !result && (
            <p className={s.warnInline}>AI evaluation is off (no provider configured), so checking is unavailable right now.</p>
          )}
          {!result && !recording && !checking && (
            <button type="button" className={s.ghost} onClick={() => void speak(question.text, lang)}>🔊 Hear the question</button>
          )}

          {(recording || (typing && !result)) && (
            <div className={s.answerBox}>
              {recording ? (
                <>
                  <div className={s.timer} data-band={band}>
                    <span>{clock(elapsed)}</span>
                    <span>{bandLabel} · target {lo}–{hi}s</span>
                  </div>
                  <div className={s.paceTrack} aria-hidden>
                    <div className={s.paceSweet} style={{ left: `${sweetLeft}%`, width: `${sweetWidth}%` }} />
                    <div className={s.paceFill} data-band={band} style={{ width: `${pacePct}%` }} />
                  </div>
                  <p className={s.liveText}>
                    {text} <span className={s.muted}>{interim}</span>
                    {!text && !interim ? <span className={s.muted}>Listening… speak now.</span> : null}
                  </p>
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
              <button type="button" className={s.primary} onClick={props.onNewDay}>Start today&apos;s lesson</button>
            ) : typing ? (
              <>
                <button type="button" className={s.primary} disabled={checking || wordCount < 2 || !props.aiReady} onClick={() => void check(text, null)}>
                  Check
                </button>
                {canListen && (
                  <button type="button" className={s.link} onClick={() => { setTyping(false); setText(""); }}>
                    Use the mic instead
                  </button>
                )}
              </>
            ) : recording ? (
              <button type="button" className={s.micBtn} data-on="" onClick={() => void done()} aria-label="Done, check my answer">
                ■<span>Done</span>
              </button>
            ) : (
              <>
                <button type="button" className={s.micBtn} disabled={checking} onClick={startRec} aria-label="Start answering">
                  🎤<span>{checking ? "…" : "Speak"}</span>
                </button>
                <button type="button" className={s.link} onClick={() => setTyping(true)}>Type instead</button>
              </>
            )}
          </footer>
        ) : (
          <ResultSheet
            result={result}
            prevScore={prevScore}
            stage={stage.stage}
            lang={lang}
            modelAnswer={question.modelAnswer}
            progressNote={props.progressNote}
            onRetry={props.onRetry}
            onContinue={props.onContinue}
          />
        )}
      </div>
    </div>
  );
}

function ResultSheet({
  result,
  prevScore,
  stage,
  lang,
  modelAnswer,
  progressNote,
  onRetry,
  onContinue,
}: {
  result: DrillAttempt;
  prevScore: number | null;
  stage: DrillStage;
  lang: string;
  modelAnswer: string | null;
  progressNote: string;
  onRetry: () => void;
  onContinue: () => void;
}) {
  const tone = result.score >= 4 ? "good" : result.score === 3 ? "ok" : "low";
  const title = result.score >= 4 ? "Clear answer!" : result.score === 3 ? "Nearly there" : "Let's tighten it";
  const [lo, hi] = STAGES[stage].seconds;
  const improved = prevScore !== null && result.score > prevScore;

  return (
    <section className={s.sheet} data-tone={tone} aria-live="polite">
      <div className={s.sheetHead}>
        <h2>{title}</h2>
        {improved ? (
          <span className={s.deltaChip}>{prevScore}/5 → {result.score}/5</span>
        ) : (
          <span className={s.score}>{result.score}/5</span>
        )}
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
          <button type="button" className={s.shadowBtn} onClick={() => void speak(result.rewrite!, lang)}>
            🔊 Listen &amp; shadow
          </button>
        </details>
      )}
      {modelAnswer && (
        <details className={s.more}>
          <summary>Your model answer</summary>
          <p>{modelAnswer}</p>
          <button type="button" className={s.shadowBtn} onClick={() => void speak(modelAnswer, lang)}>
            🔊 Listen to model answer
          </button>
        </details>
      )}
      <details className={s.more}>
        <summary>What you said</summary>
        <p>{result.transcript}</p>
      </details>
      <div className={s.sheetActions}>
        <button type="button" className={result.score < 4 ? s.primary : s.secondary} onClick={onRetry}>Try again with the fix</button>
        <button type="button" className={result.score < 4 ? s.secondary : s.primary} onClick={onContinue}>Continue</button>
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
    <div className={s.focusBackdrop}>
      <div className={s.focus} role="dialog" aria-modal="true" aria-label={`${spec.name} feedback`}>
        <header className={s.focusTop}>
          <button type="button" className={s.close} onClick={props.onHome} aria-label="Back to drill home">✕</button>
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
          <button type="button" className={s.primary} onClick={props.onNext}>
            {props.next ? `Next: ${STAGES[props.next].name}` : "Back to drill home"}
          </button>
        </footer>
      </div>
    </div>
  );
}

// ---- mix summary ----------------------------------------------------------------------

function MixSummaryScreen(props: {
  queue: MixItem[];
  attempts: DrillAttempt[];
  xpToday: number;
  streak: number;
  onAnother: () => void;
  onHome: () => void;
}) {
  const earnedXp = props.attempts.reduce((sum, a) => sum + a.xp, 0);
  const avg = props.attempts.length ? Math.round((props.attempts.reduce((sum, a) => sum + a.score, 0) / props.attempts.length) * 10) / 10 : 0;
  return (
    <div className={s.focusBackdrop}>
      <div className={s.focus} role="dialog" aria-modal="true" aria-label="Mix complete">
        <header className={s.focusTop}>
          <button type="button" className={s.close} onClick={props.onHome} aria-label="Back to drill home">✕</button>
        </header>
        <div className={s.qBody}>
          <p className={s.kicker}>Mix complete</p>
          <h1 className={s.question}>{props.queue.length}-rep session done 🎉</h1>
          <div className={s.tiles}>
            <div><b>+{earnedXp}</b><span>session XP</span></div>
            <div><b>{avg || "—"}</b><span>avg /5</span></div>
            <div><b>🔥 {props.streak}</b><span>day streak</span></div>
          </div>
          <ul className={s.answerList}>
            {props.attempts.map((a) => (
              <li key={a.id}>
                <b>{a.score}/5</b> [{STAGES[a.stage].name}] {a.question}
                {a.attempt > 1 ? ` (try ${a.attempt})` : ""}
                <small>Fix: {a.fix}</small>
              </li>
            ))}
          </ul>
          <p className={s.doneLine}>⚡ {props.xpToday} XP today</p>
        </div>
        <footer className={s.focusFoot}>
          <button type="button" className={s.primary} onClick={props.onHome}>Back to drill home</button>
          <button type="button" className={s.link} onClick={props.onAnother}>Run another mix</button>
        </footer>
      </div>
    </div>
  );
}
