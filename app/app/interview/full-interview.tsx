"use client";

import { useEffect, useRef, useState } from "react";
import {
  discardFullAction,
  finishFullAction,
  fullDebriefAction,
  fullTurnAction,
  resumeFullAction,
  startFullAction,
  type FullDebriefResult,
} from "./full-actions";
import { canScoreFull, topicsAsked, type FullSession } from "@/lib/interview/full-session";
import { PROBE_KINDS, TONES, type ProbeKind, type Tone, type Verdict } from "@/lib/interview/mock";
import { agentState, captionWindow, rmsLevel, type AgentState } from "@/lib/interview/agent";
import { combineVoice, deliveryNotes, FILLERS_PER_100_LIMIT, pitchHz, summarizeVoice, type VoiceFrame, type VoiceSummary } from "@/lib/interview/voice";
import { outOfFive } from "@/lib/interview/score";
import { endOfTurnMs, shouldCutIn, type TurnSettings } from "@/lib/interview/turn-taking";
import type { FullInterviewCard } from "@/lib/services/full-interview";
import { ScoreCard } from "./score-card";
import { LANGS, onSpeakingChange, openMicLevel, primeAudio, recognitionCtor, speak, speechActivity, stopSpeaking, type MicMeter, type SpeechRecognitionLike } from "./speech";
import { RateLine } from "./rate-line";
import ui from "../ui.module.css";
import styles from "./workspace.module.css";
import { Dialog } from "./dialog";
import { interviewRequest } from "./request";
import { InterviewAvatar } from "./interview-avatar";
import { questionPracticeHref } from "@/lib/interview/question-link";
import { useRouter, useSearchParams } from "next/navigation";
import { interviewPreferences, lastPracticeKey } from "@/lib/interview/launch";

/**
 * The full mock interview (docs/FULL-INTERVIEW.md): one application's round, many topics, one
 * debrief. Same room as the single-question mock - the avatar, voice, hands-free mic, captions
 * and delivery metrics - but the interviewer moves through the round, choosing each next
 * question from what code allows after your answer. The agenda is not shown during the call (a
 * real interviewer does not show it); the debrief shows the path taken.
 *
 * The session is saved on the server after every turn, so a refresh can resume it.
 *
 * Turn-taking (lib/interview/turn-taking.ts): hands-free ends an answer on a silence whose length
 * depends on whether it sounds finished, and only once the mic is quiet too; a long ramble gets
 * cut in on. Each turn logs "[interview-latency]" to the console: from your last word to the
 * interviewer's voice, split into the end-of-turn wait, the server and the voice.
 */

const VOICE_FRAME_MS = 50;
const SETTINGS_KEY = "jobsearch.mock-interview";
const GREETING = "Hi, thanks for making the time. Let's get started.";

const TONE_LABEL: Record<Tone, string> = { friendly: "Friendly", neutral: "Neutral", tough: "Tough" };
const PROBE_LABEL: Record<ProbeKind, string> = {
  numbers: "Number check",
  ownership: "What you did",
  result: "The result",
  specificity: "Specifics",
  reflection: "Reflection",
  depth: "Judgement",
};
const VERDICT_LABEL: Record<Verdict, string> = { held: "Held up", partial: "Partly", weak: "Did not hold" };
const VERDICT_TONE: Record<Verdict, string> = { held: "good", partial: "mid", weak: "attention" };
const STATE_LABEL: Record<AgentState, string> = { idle: "Your turn", listening: "Listening", thinking: "Thinking…", speaking: "Speaking", done: "Interview over" };

type Busy = "start" | "turn" | "feedback" | null;

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function moveLabel(move: string | undefined): string | null {
  if (!move) return null;
  if (move === "deepen") return "Went deeper";
  if (move.startsWith("probe:")) {
    const k = PROBE_KINDS.find((p) => p === move.slice(6));
    return k ? `Probed: ${PROBE_LABEL[k]}` : null;
  }
  return null;
}

export function FullInterview({
  card,
  maxTopics,
  questionBase,
  turn,
  userId,
}: {
  userId?: string;
  card: FullInterviewCard;
  maxTopics: number;
  questionBase: Record<string, string>;
  /** Hands-free end-of-turn settings (INTERVIEW_TURN_*); null = the candidate presses "Done answering". */
  turn: TurnSettings | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const direct = Boolean(params.get("launch"));
  const directLanding = direct && params.get("view") !== "prepare";
  const exit = () => {
    if (directLanding) {
      window.location.assign("/app/interview");
      return;
    }
    router.push(`/app/interview?${new URLSearchParams(questionBase)}`);
    router.refresh();
  };
  const [preferencesReady, setPreferencesReady] = useState(false);
  const joined = useRef(false);
  const micAllowed = useRef(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const reportOpened = useRef<string | null>(null);
  const questionHref = (id: string) => questionPracticeHref(questionBase, id);
  const [tone, setTone] = useState<Tone>("neutral");
  const [voice, setVoice] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [lang, setLang] = useState("en-US");
  const [canListen, setCanListen] = useState(false);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [session, setSession] = useState<FullSession | null>(null);
  const [draft, setDraft] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendFailed, setSendFailed] = useState(false);
  const [debrief, setDebrief] = useState<FullDebriefResult | null>(null);
  const [typing, setTyping] = useState(true);
  const typingRef = useRef(true);
  const [showTranscript, setShowTranscript] = useState(false);
  const [caption, setCaption] = useState<{ who: string; text: string } | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [clock, setClock] = useState(0);
  const clockRef = useRef(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  /** Paused: mic and voice off, clock stopped, the half-said answer kept. */
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const pausedAt = useRef(0);
  /** A line the interviewer could not finish (or had not started) because you paused: said on Resume. */
  const pendingLine = useRef<string | null>(null);
  /** Discard asks once, on the call bar itself, before throwing the interview away. */
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const listeningRef = useRef(false);
  const busyRef = useRef<Busy>(null);
  const silence = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftRef = useRef("");
  const interimRef = useRef("");
  const sessionRef = useRef<FullSession | null>(null);
  const idRef = useRef<string | null>(null);
  const handsFreeRef = useRef(handsFree);
  const mic = useRef<MicMeter | null>(null);
  const voiceFrames = useRef<VoiceFrame[]>([]);
  const voiceClock = useRef<{ start: number; timer: ReturnType<typeof setInterval> | null }>({ start: 0, timer: null });
  const spoken = useRef<VoiceSummary[]>([]);
  const gen = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  /** For the latency log: when the last word was heard, when the answer went, when the reply came. */
  const lastWordAt = useRef(0);
  const latency = useRef<{ lastWord: number; sent: number; replied: number } | null>(null);

  draftRef.current = draft;
  interimRef.current = interim;
  sessionRef.current = session;
  idRef.current = sessionId;
  handsFreeRef.current = handsFree;
  busyRef.current = busy;

  useEffect(() => {
    setCanListen(recognitionCtor() !== null);
    try {
      const saved = interviewPreferences(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null"));
      setTone(saved.tone); setVoice(saved.voice); setHandsFree(saved.handsFree);
      if (LANGS.some((l) => l.id === saved.lang)) setLang(saved.lang);
      typingRef.current = saved.input === "type"; setTyping(typingRef.current);
    } catch {
      /* defaults are fine */
    }
    setPreferencesReady(true);
    const off = onSpeakingChange((on) => {
      setSpeaking(on);
      const l = latency.current;
      if (!on || !l) return;
      latency.current = null;
      const now = performance.now();
      const ms = (a: number, b: number) => Math.round(b - a);
      console.info(
        `[interview-latency] total=${ms(l.lastWord, now)}ms wait=${ms(l.lastWord, l.sent)}ms server=${ms(l.sent, l.replied)}ms voice=${ms(l.replied, now)}ms`,
      );
    });
    return () => {
      flushProgress();
      off();
      gen.current += 1;
      stopListening();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!session) return;
    const id = setInterval(() => {
      const a = speechActivity(rmsLevel);
      if (a.speaking && a.text) setCaption({ who: "Interviewer", text: captionWindow(a.text, a.progress) });
      else if (listeningRef.current && (interimRef.current || draftRef.current)) setCaption({ who: "You", text: captionWindow(`${draftRef.current} ${interimRef.current}`.trim(), 1, 14) });
      else {
        const last = [...(sessionRef.current?.turns ?? [])].reverse().find((t) => t.role === "interviewer");
        setCaption(last ? { who: "Interviewer", text: last.text } : null);
      }
      setMicLevel(mic.current ? mic.current.level() : 0);
      if (startedAt && sessionRef.current?.status === "running" && !pausedRef.current) {
        clockRef.current = (Date.now() - startedAt) / 1000;
        setClock(clockRef.current);
      }
    }, 100);
    return () => clearInterval(id);
  }, [session, startedAt]);

  useEffect(() => {
    if (debrief?.scores) endRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [debrief]);

  const getAgentState = (): AgentState =>
    agentState({
      ended: sessionRef.current?.status === "done" && busyRef.current !== "feedback",
      busy: busyRef.current !== null,
      speaking: speechActivity(rmsLevel).speaking,
      listening: listeningRef.current,
    });
  const getLevel = () => {
    const a = speechActivity(rmsLevel);
    return a.speaking ? a.level : mic.current ? mic.current.level() : 0;
  };

  function clearSilence() {
    if (silence.current) clearTimeout(silence.current);
    silence.current = null;
  }

  function stopListening() {
    clearSilence();
    listeningRef.current = false;
    setListening(false);
    setInterim("");
    interimRef.current = "";
    // Detach first: a stopped recognition still delivers its last results, and those landed in
    // the next answer's draft (20 Nov: one answer recorded twice).
    const r = recognition.current;
    recognition.current = null;
    if (r) {
      r.onresult = null;
      r.onend = null;
      r.onerror = null;
      try {
        r.stop();
      } catch {
        /* already stopped */
      }
    }
    if (voiceClock.current.timer) clearInterval(voiceClock.current.timer);
    voiceClock.current.timer = null;
    mic.current?.close();
    mic.current = null;
    setMicLevel(0);
  }

  /** End the answer after `ms` of silence - but only if the microphone is quiet too. */
  function armEndOfTurn(ms: number) {
    clearSilence();
    if (!turn) return;
    silence.current = setTimeout(() => {
      if (!listeningRef.current || !`${draftRef.current}${interimRef.current}`.trim()) return;
      if (mic.current && mic.current.level() > turn.quietLevel) return armEndOfTurn(turn.silenceMs);
      void send();
    }, ms);
  }

  function startListening() {
    if (direct && !micAllowed.current) return;
    const Ctor = recognitionCtor();
    if (!Ctor || typingRef.current || listeningRef.current) return;
    stopSpeaking();
    const r = new Ctor();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      if (recognition.current !== r) return;
      let add = "";
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) add += res[0].transcript;
        else live += res[0].transcript;
      }
      const d = draftRef.current;
      const next = add.trim() ? (d ? `${d.trimEnd()} ${add.trim()}` : add.trim()) : d;
      draftRef.current = next;
      interimRef.current = live;
      setDraft(next);
      setInterim(live);
      lastWordAt.current = performance.now();
      clearSilence();
      if (!handsFreeRef.current || !turn) return;
      const said = `${next} ${live}`.trim();
      if (add.trim() && !live.trim() && shouldCutIn(next, turn)) return void send({ cutIn: true });
      armEndOfTurn(endOfTurnMs(said, turn));
    };
    r.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted") setError(`Transcription stopped: ${e.error}.`);
    };
    r.onend = () => {
      if (listeningRef.current) {
        try {
          r.start();
        } catch {
          /* the next onend retries */
        }
      }
    };
    recognition.current = r;
    listeningRef.current = true;
    setListening(true);
    r.start();
    void openMicLevel(rmsLevel, pitchHz).then((m) => {
      if (!m || !listeningRef.current) return m?.close();
      mic.current = m;
      if (!voiceFrames.current.length) voiceClock.current.start = performance.now();
      voiceClock.current.timer = setInterval(() => {
        if (mic.current) voiceFrames.current.push({ t: performance.now() - voiceClock.current.start, ...mic.current.sample() });
      }, VOICE_FRAME_MS);
    });
  }

  function chooseInputMode(type: boolean) {
    typingRef.current = type;
    setTyping(type);
    if (type) stopListening();
  }

  function editAnswer(value: string) {
    // Corrections replace the displayed transcription; a late recognizer result cannot append it again.
    chooseInputMode(true);
    draftRef.current = value;
    setDraft(value);
  }

  const voiceFor = (answer: string) => summarizeVoice(voiceFrames.current, VOICE_FRAME_MS, answer.split(/\s+/).filter(Boolean).length);

  async function interviewerSays(text: string) {
    if (pausedRef.current) {
      pendingLine.current = text;
      return;
    }
    const g = gen.current;
    if (voice) await speak(text, lang);
    if (g !== gen.current) return;
    if (pausedRef.current) {
      // Paused mid-sentence: say the whole line again on Resume.
      pendingLine.current = text;
      return;
    }
    if (handsFreeRef.current && canListen && !typingRef.current && sessionRef.current?.status === "running") startListening();
  }

  function enter(id: string, s: FullSession, greet: boolean) {
    joined.current = true;
    setSessionId(id);
    setSession(s);
    sessionRef.current = s;
    idRef.current = id;
    let elapsed = 0;
    try {
      const kept = Number(sessionStorage.getItem(`interview:full-clock:${id}`));
      if (Number.isFinite(kept) && kept >= 0 && kept <= 604800) elapsed = kept;
      setDraft(sessionStorage.getItem(`interview:full:${id}`) ?? "");
      if (userId) localStorage.setItem(lastPracticeKey(userId), JSON.stringify({ kind: "full", applicationId: card.applicationId }));
    } catch { /* Storage is a convenience; server turns remain authoritative. */ }
    setStartedAt(Date.now() - elapsed * 1000);
    clockRef.current = elapsed; setClock(elapsed);
    pausedRef.current = false; setPaused(false); setShowTranscript(false); reportOpened.current = null;
    const query = new URLSearchParams(window.location.search);
    query.set("launch", "resume"); query.set("session", id); query.delete("report");
    window.history.replaceState(null, "", `/app/interview?${query}`);
    setDebrief(null);
    const last = [...s.turns].reverse().find((t) => t.role === "interviewer");
    if (s.status === "running" && last) void interviewerSays(greet && voice ? `${GREETING} ${last.text}` : last.text);
  }

  async function start() {
    gen.current += 1;
    stopListening();
    stopSpeaking();
    primeAudio();
    spoken.current = [];
    voiceFrames.current = [];
    setError(null);
    setBusy("start");
    const r = await interviewRequest(startFullAction({ applicationId: card.applicationId, tone }));
    setBusy(null);
    if (r.error || !r.session || !r.sessionId) return setError(r.error ?? "Could not start.");
    enter(r.sessionId, r.session, true);
  }

  async function resume(id: string) {
    primeAudio();
    setError(null);
    setBusy("start");
    const r = await interviewRequest(resumeFullAction(id, card.applicationId));
    setBusy(null);
    if (r.error || !r.session || !r.sessionId) return setError(r.error ?? "Could not resume.");
    enter(r.sessionId, r.session, false);
  }

  async function showLast(id: string) {
    setError(null);
    setBusy("feedback");
    const r = await interviewRequest(fullDebriefAction(id, card.applicationId));
    setBusy(null);
    if (!r.session) return setError(r.error ?? "No debrief.");
    if (r.error) setError(r.error);
    setSession(r.session);
    setSessionId(id);
    setDebrief(r);
    setClock(r.durationSeconds ?? 0);
  }

  async function send(opts: { cutIn?: boolean } = {}) {
    const id = idRef.current;
    const s = sessionRef.current;
    const answer = `${draftRef.current} ${interimRef.current}`.trim();
    if (!id || !s || !answer || s.status === "done" || busyRef.current) return;
    // Taken at once, before any await: a second send (a late timer, a double click) finds no answer.
    busyRef.current = "turn";
    draftRef.current = "";
    interimRef.current = "";
    stopListening();
    const v = voiceFor(answer);
    setBusy("turn");
    setSendFailed(false);
    setDraft("");
    setError(null);
    const g = gen.current;
    const sent = performance.now();
    const r = await interviewRequest(fullTurnAction({ sessionId: id, answer, turns: s.turns.length, cutIn: opts.cutIn }));
    if (g !== gen.current) return;
    const restore = () => {
      draftRef.current = answer;
      setDraft(answer);
    };
    if (r.retryAfter) {
      restore();
      setError(r.error ?? null);
      setBusy(null);
      busyRef.current = null;
      setTimeout(() => {
        if (g === gen.current) void send(opts);
      }, r.retryAfter * 1000);
      return;
    }
    setBusy(null);
    busyRef.current = null;
    if (r.error || !r.session) {
      setSendFailed(true);
      restore();
      return setError(r.error ?? "The interviewer lost the thread.");
    }
    setSession(r.session);
    sessionRef.current = r.session;
    if (r.ignored) {
      // Already recorded (a double submit): carry on from the saved session, say nothing twice.
      if (r.session.status === "running" && !pausedRef.current && handsFreeRef.current && canListen && !typing) startListening();
      return;
    }
    if (v) spoken.current.push(v);
    voiceFrames.current = [];
    latency.current = voice ? { lastWord: lastWordAt.current || sent, sent, replied: performance.now() } : null;
    if (r.timing) console.info(`[full-turn] server load=${r.timing.load}ms model=${r.timing.model}ms save=${r.timing.save}ms`);
    const last = r.session.turns[r.session.turns.length - 1];
    if (r.session.status === "done") {
      if (voice) void speak(last.text, lang);
      void finish();
    } else void interviewerSays(last.text);
  }

  /** Hold everything still: no voice, no mic, no auto-send, no clock. What you had said is kept. */
  function syncClock() {
    if (startedAt !== null && !pausedRef.current) {
      clockRef.current = Math.max(clockRef.current, (Date.now() - startedAt) / 1000);
      setClock(clockRef.current);
    }
  }

  function pause() {
    if (pausedRef.current || sessionRef.current?.status !== "running") return;
    syncClock();
    pausedRef.current = true;
    setPaused(true);
    pausedAt.current = Date.now();
    const keep = `${draftRef.current} ${interimRef.current}`.trim();
    draftRef.current = keep;
    setDraft(keep);
    stopListening();
    stopSpeaking();
    clearSilence();
  }

  /** Carry on: the interviewer repeats a line you paused over, else listening starts again. */
  function unpause() {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    setPaused(false);
    const away = Date.now() - pausedAt.current;
    setStartedAt((t) => (t === null ? t : t + away));
    primeAudio();
    const line = pendingLine.current;
    pendingLine.current = null;
    if (line) void interviewerSays(line);
    else if (handsFreeRef.current && canListen && !typingRef.current && sessionRef.current?.status === "running") startListening();
  }

  function keepGoing() {
    setConfirmDiscard(false);
    unpause();
  }

  /** Throw the running interview away: no debrief, and it is deleted, so it never shows as a report. */
  async function discard() {
    const id = idRef.current;
    gen.current += 1;
    stopListening();
    stopSpeaking();
    clearSilence();
    setConfirmDiscard(false);
    if (id) {
      const r = await interviewRequest(discardFullAction(id));
      if (r.error) return setError(r.error);
    }
    pausedRef.current = false;
    setPaused(false);
    pendingLine.current = null;
    draftRef.current = "";
    setDraft("");
    setSession(null);
    sessionRef.current = null;
    setSessionId(null);
    idRef.current = null;
    setDebrief(null);
    setShowTranscript(false);
    exit();
  }

  async function finish() {
    const id = idRef.current;
    const s = sessionRef.current;
    if (!id || !s || busyRef.current) return;
    syncClock();
    gen.current += 1;
    pausedRef.current = false;
    setPaused(false);
    pendingLine.current = null;
    stopListening();
    clearSilence();
    const pending = s.status === "running" ? `${draftRef.current} ${interimRef.current}`.trim() : "";
    if (!canScoreFull(s, pending)) {
      setError("There isn't enough said yet to give feedback - answer at least one question in a few full sentences.");
      return;
    }
    stopSpeaking();
    setBusy("feedback");
    busyRef.current = "feedback";
    setError(null);
    const v = pending ? voiceFor(pending) : null;
    const r = await interviewRequest(finishFullAction({ sessionId: id, answer: pending || undefined, durationSeconds: clockRef.current, voice: combineVoice(v ? [...spoken.current, v] : spoken.current) }));
    setBusy(null);
    busyRef.current = null;
    if (r.session) {
      setSession(r.session);
      sessionRef.current = r.session;
    }
    if (r.error) return setError(r.error);
    setDraft("");
    setDebrief(r);
    reportOpened.current = id;
    setClock(r.durationSeconds ?? clockRef.current);
    const query = new URLSearchParams(params.toString());
    query.set("report", id);
    router.replace(`/app/interview?${query}`, { scroll: false });
  }

  const topicTitle = (id: string) => session?.plan.topics.find((t) => t.id === id)?.short ?? id;

  const report = params.get("report");
  useEffect(() => {
    if (!direct || !preferencesReady || joined.current || report) return;
    joined.current = true;
    if (params.get("launch") === "resume") {
      const id = params.get("session");
      if (id) void resume(id); else setError("That paused interview is no longer available. Start a new interview from Interview.");
    } else void start();
    // A single join per room mount. URL updates after joining must not create another session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direct, preferencesReady, report]);
  useEffect(() => {
    if (!report || reportOpened.current === report) return;
    reportOpened.current = report;
    void showLast(report);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report]);

  useEffect(() => {
    if (!sessionId || session?.status !== "running") return;
    const timer = setTimeout(() => {
      try { sessionStorage.setItem(`interview:full:${sessionId}`, `${draft} ${interim}`.trim()); } catch { /* Save & leave reports unavailable storage. */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [sessionId, session?.status, draft, interim]);

  function flushProgress() {
    const id = idRef.current;
    if (!id || sessionRef.current?.status !== "running") return;
    try {
      sessionStorage.setItem(`interview:full:${id}`, `${draftRef.current} ${interimRef.current}`.trim());
      sessionStorage.setItem(`interview:full-clock:${id}`, String(clockRef.current));
    } catch { /* The explicit leave control reports unavailable storage. */ }
  }

  useEffect(() => {
    window.addEventListener("pagehide", flushProgress);
    // The main cleanup flushes before stopping speech clears the interim words.
    return () => window.removeEventListener("pagehide", flushProgress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sessionId || session?.status !== "running") return;
    try { sessionStorage.setItem(`interview:full-clock:${sessionId}`, String(clock)); } catch { /* Save & leave reports storage failures. */ }
  }, [sessionId, session?.status, clock]);

  function saveAndLeave() {
    syncClock();
    const keep = `${draftRef.current} ${interimRef.current}`.trim();
    try { if (sessionId) { sessionStorage.setItem(`interview:full:${sessionId}`, keep); sessionStorage.setItem(`interview:full-clock:${sessionId}`, String(clockRef.current)); } }
    catch { setError("Your unfinished answer could not be kept. Copy it before leaving."); return; }
    draftRef.current = keep;
    setDraft(keep);
    stopListening(); stopSpeaking(); exit();
  }

  if (!session) {
    if (report) return <div className={styles.room}><button type="button" className={ui.textBtn} onClick={exit}>Back to preparation</button><p role="status">{error ?? "Opening saved session…"}</p></div>;
    if (direct) return <div className={styles.room} data-interview-room=""><h1>{card.company || "General practice"}</h1><p role={error ? "alert" : "status"}>{error ?? "Joining interview…"}</p>{error && <button type="button" className={ui.btn} disabled={busy !== null} onClick={() => void (params.get("launch") === "resume" && params.get("session") ? resume(params.get("session")!) : start())}>Retry joining</button>}<button type="button" className={ui.textBtn} onClick={exit}>Back to Interview</button></div>;
    return <Dialog title="Mock setup" onClose={exit}>
      <section>
        <p>{card.source === "general" ? "General practice" : `${card.company} · ${card.role}`}</p>
        <p className={ui.sub}>Up to {Math.min(maxTopics, card.topics)} topics · adaptive follow-ups · one debrief</p>
        <label className={ui.toggle}>Interviewer style<select className={ui.input} value={tone} onChange={(e) => setTone(e.target.value as Tone)}>{TONES.map((t) => <option key={t} value={t}>{TONE_LABEL[t]}</option>)}</select></label>
        <label className={ui.toggle}>Your answers<select className={ui.input} value={typing ? "type" : "voice"} onChange={(e) => chooseInputMode(e.target.value === "type")}><option value="type">Type</option><option value="voice" disabled={!canListen}>Voice{!canListen ? " (unavailable)" : ""}</option></select></label>
        <label className={ui.toggle}><input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} />Interviewer speaks</label>
        {!typing && <><label className={ui.toggle}>Accent<select className={ui.input} value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label><label className={ui.toggle}><input type="checkbox" checked={handsFree} onChange={(e) => setHandsFree(e.target.checked)} />Hands-free</label><p className={ui.sub}>Voice transcription uses your browser’s speech service. Inspect and edit the words before sending; turn off hands-free to send manually.</p></>}
        {error && <p role="alert">{error}</p>}
      </section>
      <footer><button type="button" className={ui.btn} onClick={exit}>Cancel</button><button type="button" className={ui.btn} data-primary="" disabled={busy !== null} onClick={() => void (card.runningId ? resume(card.runningId) : start())}>{busy ? "Joining…" : card.runningId ? "Resume interview" : "Start interview"}</button></footer>
    </Dialog>;
  }

  // ---- room -------------------------------------------------------------------------------
  const done = session.status === "done";
  const live = agentState({ ended: done && busy !== "feedback", busy: busy !== null, speaking, listening });
  const asked = topicsAsked(session).length;
  const hasAnswer = Boolean(`${draft}${interim}`.trim());

  return (
    <div className={styles.room} data-interview-room="">
      <div className={styles.roomHead}><div><b>{session.plan.company || "General practice"}</b><p>Full mock interview{card.role ? ` · ${card.role}` : ""}</p></div><button className={ui.textBtn} type="button" disabled={busy !== null} onClick={() => { if (done) exit(); else if (directLanding) saveAndLeave(); else { pause(); setLeaveOpen(true); } }}>{done ? directLanding ? "Back to Interview" : "Back to prepare" : directLanding ? "Pause & leave" : "Leave"}</button></div>
      <div className={styles.roomHead}><span className={ui.sub}>{asked} of {Math.min(session.settings.maxTopics, session.plan.topics.length)} topics · {fmt(clock)}</span><span role="status" className={ui.sub}>{busy === "turn" ? "Saving answer…" : error ? (done ? "Feedback unavailable" : sendFailed ? "Not synced · retry below" : "Needs attention") : hasAnswer ? "Answer not sent" : busy === "feedback" ? "Preparing feedback…" : "Sent answers saved"}</span></div>
      <div className={styles.roomStage} data-state={live}>
        <InterviewAvatar getState={getAgentState} getLevel={getLevel} label={`AI interviewer, ${STATE_LABEL[live].toLowerCase()}`} />
        <div className={styles.roomStatus}><b>AI interviewer</b><span aria-live="polite">{busy === "feedback" ? "Writing your debrief…" : paused && !done ? "Paused" : STATE_LABEL[live]}</span></div>
        <p className={styles.caption}>{caption?.who === "Interviewer" ? caption.text : [...session.turns].reverse().find((t) => t.role === "interviewer")?.text}</p>
      </div>
      {!done && <div className={styles.answer}>
        <div className={styles.roomHead}><b>Your answer</b><div className={ui.segmented}><button type="button" className={ui.segment} aria-pressed={typing} onClick={() => editAnswer(`${draftRef.current} ${interimRef.current}`.trim())}>Type</button><button type="button" className={ui.segment} aria-pressed={!typing} disabled={!canListen || busy !== null} onClick={() => { micAllowed.current = true; chooseInputMode(false); startListening(); }}>Voice</button></div></div>
        <textarea className={ui.answerBox} value={interim ? `${draft} ${interim}`.trim() : draft} onChange={(e) => editAnswer(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }} placeholder="Answer as you would in an interview." aria-label="Your answer" disabled={busy !== null} />
        {!typing && <button type="button" className={ui.textBtn} onClick={listening ? stopListening : startListening} disabled={busy !== null}>{listening ? "Stop microphone" : "Start microphone"}</button>}
        <div className={styles.roomControls}><button type="button" className={ui.textBtn} disabled={busy !== null} onClick={() => { pause(); setEndOpen(true); }}>End & review</button><button className={ui.btn} data-primary="" type="button" disabled={busy !== null || !hasAnswer} onClick={() => void send()}>{busy === "turn" ? "Sending…" : sendFailed ? "Retry answer" : "Send answer"}</button></div>
      </div>}
      {leaveOpen && <Dialog title="Leave this session?" onClose={() => { setLeaveOpen(false); unpause(); }}><p>Sent answers are saved. Save & leave also keeps your unfinished answer on this browser.</p><footer><button type="button" className={ui.btn} onClick={() => { setLeaveOpen(false); unpause(); }}>Keep going</button><button type="button" className={ui.btn} onClick={() => { setLeaveOpen(false); setConfirmDiscard(true); }}>Discard session</button><button type="button" className={ui.btn} data-primary="" onClick={saveAndLeave}>Save & leave</button></footer></Dialog>}
      {confirmDiscard && <Dialog title="Discard session?" onClose={() => { setConfirmDiscard(false); unpause(); }}><p>This deletes the session without feedback.</p><footer><button type="button" className={ui.btn} onClick={keepGoing}>Keep going</button><button type="button" className={ui.btn} data-danger="" onClick={() => void discard()}>Discard session</button></footer></Dialog>}
      {endOpen && <Dialog title="End & review?" onClose={() => { setEndOpen(false); unpause(); }}><p>{hasAnswer ? "Your unfinished answer will be included in the review." : canScoreFull(session) ? "Review the topics you answered. Unasked topics are not scored." : "There are no answers to review yet. You can leave without a score."}</p><footer><button type="button" className={ui.btn} onClick={() => { setEndOpen(false); unpause(); }}>Keep going</button><button type="button" className={ui.btn} data-primary="" onClick={() => { setEndOpen(false); if (canScoreFull(session, draft)) void finish(); else saveAndLeave(); }}>{canScoreFull(session, draft) ? "End & review" : "Save & leave"}</button></footer></Dialog>}
      {error && <p role="alert" className={ui.warn}>{error}</p>}

      <div className={ui.debriefBar}>
        <button className={ui.btn} type="button" aria-expanded={showTranscript} onClick={() => setShowTranscript((t) => !t)}>
          {showTranscript ? "Hide transcript" : "Show transcript"}
        </button>
        <span className={ui.callBarGap} />
        {done && (
          <button
            className={ui.textBtn}
            type="button"
            onClick={() => router.push(`/app/interview?${new URLSearchParams({ ...questionBase, view: "history" })}`)}
            disabled={busy !== null}
          >
            Past interviews
          </button>
        )}
        {done && (
          <button className={ui.textBtn} type="button" onClick={() => void start()} disabled={busy !== null}>
            Start a new interview
          </button>
        )}
      </div>

      {showTranscript && done && sessionId && (
        <p className={ui.sub}>
          Feedback on the interviewer, separate from your practice score.{" "}
          <a href="/api/interview-eval" download>
            Download the eval set
          </a>
        </p>
      )}
      {showTranscript && (
        <ol className={ui.transcript} aria-label="Transcript">
          {session.turns.map((t, i) => (
            <li key={`${sessionId}:${i}`} className={ui.turn} data-role={t.role}>
              <span className={ui.turnWho}>
                {t.role === "interviewer" ? "Interviewer" : "You"}
                {t.role === "interviewer" && ` · ${topicTitle(t.topicId)}`}
                {moveLabel(t.move) ? ` · ${moveLabel(t.move)}` : ""}
              </span>
              <p>{t.text}</p>
              {done && sessionId && t.role === "interviewer" && i > 0 && t.move !== "close" && (
                <RateLine sessionId={sessionId} turnIndex={i} initial={debrief?.ratings?.[i]} onSaved={(rating) => setDebrief((previous) => {
                  if (!previous) return previous;
                  const ratings = { ...previous.ratings };
                  if (rating) ratings[i] = rating; else delete ratings[i];
                  return { ...previous, ratings };
                })} />
              )}
            </li>
          ))}
        </ol>
      )}

      <div ref={endRef} />
      {debrief?.scores && (
        <>
          <div className={styles.focus}><h3>{debrief.improvements?.[0] ?? "Review your strongest next step."}</h3><p className={ui.sub}>AI practice feedback · not a hiring prediction</p><a className={ui.btn} data-primary="" href={questionHref(debrief.perTopic?.find((p) => p.verdict === "weak")?.topicId ?? debrief.perTopic?.find((p) => p.verdict === "partial")?.topicId ?? session.plan.topics[0].id)}>Retry focus question</a></div>
          <details className={ui.debriefMore}><summary>Scores and feedback</summary><ScoreCard result={debrief} /></details>

          {debrief.moments && debrief.moments.length > 0 && (
            <div className={ui.callout}>
              <h3>Your weakest moments, and a stronger version</h3>
              <ol className={ui.debriefList}>
                {debrief.moments.map((m, i) => (
                  <li key={i}>
                    <span className={ui.sectionMeta}>{topicTitle(m.topicId)}</span>
                    <p>
                      You said: <q>{m.quote}</q>
                    </p>
                    <p>
                      Stronger: <q>{m.better}</q>
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <details className={ui.debriefMore}>
            <summary>
              The path the interview took
              <span className={ui.sectionMeta}>{asked} {asked === 1 ? "topic" : "topics"}</span>
            </summary>
            <ol className={ui.debriefList}>
              {session.plan.topics.map((topic) => {
                const id = topic.id;
                const v = debrief.perTopic?.find((p) => p.topicId === id);
                const moves = session.turns.filter((t) => t.topicId === id).map((t) => moveLabel(t.move)).filter(Boolean);
                return (
                  <li key={id}>
                    {v && (
                      <span className={ui.tag} data-tone={VERDICT_TONE[v.verdict]}>
                        {v.verdict === "held" ? "On track" : "Focus next"}
                      </span>
                    )}{" "}
                    {!v && <span className={ui.tag}>Not covered</span>} <a href={questionHref(id)}>{topicTitle(id)}</a>
                    {moves.length > 0 && <span className={ui.sectionMeta}> · {moves.join(", ")}</span>}
                    {v?.note && <p className={ui.sub}>{v.note}</p>}
                  </li>
                );
              })}
            </ol>
            <p className={ui.sub}>Open a topic to practise it on its own, with its model answer and role-play.</p>
          </details>

          {((debrief.fillers && debrief.fillers.words > 0) || debrief.voice) && (
            <details className={ui.debriefMore}>
              <summary>
                Fillers and delivery
                {debrief.fillers && debrief.fillers.words > 0 && (
                  <span className={ui.sectionMeta}>
                    {debrief.fillers.per100} fillers per 100 words{debrief.fillers.per100 > FILLERS_PER_100_LIMIT ? ", too many" : ", clean"}
                  </span>
                )}
              </summary>
              <ul className={ui.debriefList}>
                {debrief.fillers && debrief.fillers.words > 0 && (
                  <li>
                    {debrief.fillers.total} in {debrief.fillers.words} words
                    {Object.keys(debrief.fillers.counts).length > 0 &&
                      `: ${Object.entries(debrief.fillers.counts)
                        .sort((a, b) => b[1] - a[1])
                        .map(([w, n]) => `“${w}” ×${n}`)
                        .join(", ")}`}
                  </li>
                )}
                {debrief.voice && deliveryNotes(debrief.voice, debrief.hedges ?? {}).map((n) => <li key={n.kind}>{n.text}</li>)}
              </ul>
            </details>
          )}
        </>
      )}
      {done && !debrief?.scores && busy !== "feedback" && (
        <div className={ui.actions}>
          <button className={ui.btn} data-primary="" type="button" onClick={() => void finish()}>
            {error ? "Try the debrief again" : "Get my debrief"}
          </button>
        </div>
      )}
    </div>
  );
}
