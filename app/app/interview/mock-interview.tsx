"use client";

import { endOfTurnMs, type TurnSettings } from "@/lib/interview/turn-taking";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { discardMockAction, endMockAction, mockFeedbackAction, mockTurnAction, startMockAction, type MockFeedbackResult } from "../actions";
import { MAX_FOLLOW_UPS, MIN_FOLLOW_UPS, TONES, canScore, type MockSession, type ProbeKind, type Tone, type Verdict } from "@/lib/interview/mock";
import { agentState, captionWindow, rmsLevel, type AgentState } from "@/lib/interview/agent";
import { combineVoice, deliveryNotes, FILLERS_PER_100_LIMIT, pitchHz, summarizeVoice, type VoiceFrame, type VoiceSummary } from "@/lib/interview/voice";
import { ScoreCard } from "./score-card";
import { reportFileName, reportMarkdown, transcriptMarkdown } from "@/lib/interview/report";
import {
  LANGS,
  onSpeakingChange,
  openMicLevel,
  primeAudio,
  recognitionCtor,
  speak,
  speechActivity,
  stopSpeaking,
  type MicMeter,
  type SpeechRecognitionLike,
} from "./speech";
import ui from "../ui.module.css";
import styles from "./workspace.module.css";
import { Dialog } from "./dialog";
import { interviewRequest } from "./request";
import { InterviewAvatar } from "./interview-avatar";
import { interviewPreferences, lastPracticeKey } from "@/lib/interview/launch";
import { resumeMockAction } from "../actions";

/**
 * A behavioural mock interview that feels like a call: an AI interviewer (a Three.js agent)
 * on a stage, live captions instead of a chat log, a mic meter for you, and meeting
 * controls. It asks, you answer, it pushes back with follow-ups, and you get feedback at
 * the end. Code picks what to probe and when to stop (lib/interview/mock.ts); the model
 * only phrases each follow-up.
 *
 * Hands-free: the interviewer speaks (ElevenLabs when configured, else the browser), then the
 * page listens; when you go quiet for a moment your answer is sent. You can always type.
 * The browser transcribes (Chrome/Edge send the audio to Google's/Microsoft's speech
 * service); JobSearch receives only text, and only the interviewer's lines go to ElevenLabs.
 * The mic meter reads loudness in the page; that audio goes nowhere.
 */

/** Said once when you join, before the question - a meeting opens with a hello. */
const GREETING = "Hi, thanks for joining. Let's get started.";

const TONE_LABEL: Record<Tone, string> = { friendly: "Friendly", neutral: "Neutral", tough: "Tough (sceptical partner)" };
const PROBE_LABEL: Record<ProbeKind, string> = {
  numbers: "Number check",
  ownership: "What you did",
  result: "The result",
  specificity: "Specifics",
  reflection: "Reflection",
  depth: "Judgement",
};
const VERDICT_LABEL: Record<Verdict, string> = { held: "held up", partial: "partly", weak: "did not hold" };
const STATE_LABEL: Record<AgentState, string> = {
  idle: "Your turn",
  listening: "Listening",
  thinking: "Thinking…",
  speaking: "Speaking",
  done: "Interview over",
};

type Busy = "start" | "turn" | "feedback" | null;

const SETTINGS_KEY = "jobsearch.mock-interview";
/** One loudness + pitch reading every 50ms while you speak. */
const VOICE_FRAME_MS = 50;
interface Settings {
  input: "type" | "voice";
  tone: Tone;
  maxFollowUps: number;
  voice: boolean;
  handsFree: boolean;
  lang: string;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function MockInterview({ questionId, applicationId, questionText, turn, context = "General practice", onClose = () => {}, autoStart = false, resumeId = null, userId }: { questionId: string; applicationId?: string; questionText: string; turn: TurnSettings | null; context?: string; onClose?: () => void; autoStart?: boolean; resumeId?: string | null; userId?: string }) {
  const params = useSearchParams();
  const directLanding = autoStart && params.get("view") !== "prepare";
  const [preferencesReady, setPreferencesReady] = useState(false);
  const joined = useRef(false);
  const micAllowed = useRef(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [tone, setTone] = useState<Tone>("neutral");
  const [maxFollowUps, setMaxFollowUps] = useState(3);
  const [voice, setVoice] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [lang, setLang] = useState("en-US");
  const [canListen, setCanListen] = useState(false);

  const [session, setSession] = useState<MockSession | null>(null);
  const [draft, setDraft] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [speaking, setSpeakingState] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendFailed, setSendFailed] = useState(false);
  const [feedback, setFeedback] = useState<MockFeedbackResult | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [typing, setTyping] = useState(true);
  const typingRef = useRef(true);
  const [caption, setCaption] = useState<{ who: "Interviewer" | "You"; text: string } | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [clock, setClock] = useState(0);
  const clockRef = useRef(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Ended before there was enough to score: say so, offer a retry - no error loop. */
  const [endedEarly, setEndedEarly] = useState(false);
  /** Discard asks once, on the call bar itself, before throwing the interview away. */
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** Paused: mic and voice off, clock stopped, the half-said answer kept. */
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const pausedAt = useRef(0);
  /** A line the interviewer could not finish (or had not started) because you paused: said on Resume. */
  const pendingLine = useRef<string | null>(null);

  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const listeningRef = useRef(false);
  const busyRef = useRef<Busy>(null);
  const silence = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftRef = useRef("");
  const interimRef = useRef("");
  const sessionRef = useRef<MockSession | null>(null);
  /** The session lives on the server; the page holds only its id. */
  const sessionIdRef = useRef<string | null>(null);
  const handsFreeRef = useRef(handsFree);
  const mic = useRef<MicMeter | null>(null);
  // Delivery: numbers per frame while you speak (never audio), one summary per spoken answer.
  const voiceFrames = useRef<VoiceFrame[]>([]);
  const voiceClock = useRef<{ start: number; timer: ReturnType<typeof setInterval> | null }>({ start: 0, timer: null });
  const spoken = useRef<VoiceSummary[]>([]);
  /** Set the moment you press End, so a reply already on its way cannot reopen the call. */
  const endedRef = useRef(false);
  /**
   * Bumped by every reset (another question, leaving the page, Try again). A reply that
   * comes back after a bump belongs to a call that is over: it must not take the stage,
   * speak, or open the mic.
   */
  const gen = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  draftRef.current = draft;
  interimRef.current = interim;
  sessionRef.current = session;
  handsFreeRef.current = handsFree;
  busyRef.current = busy;

  useEffect(() => {
    setCanListen(recognitionCtor() !== null);
    if (LANGS.some((l) => l.id === navigator.language)) setLang(navigator.language);
    try {
      const saved = interviewPreferences(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null"));
      setTone(saved.tone); setMaxFollowUps(saved.maxFollowUps); setVoice(saved.voice); setHandsFree(saved.handsFree);
      if (LANGS.some((l) => l.id === saved.lang)) setLang(saved.lang);
      typingRef.current = saved.input === "type"; setTyping(typingRef.current);
    } catch {
      /* private mode or bad JSON - defaults are fine */
    }
    setPreferencesReady(true);
    return onSpeakingChange(setSpeakingState);
  }, []);

  // Your interview settings are remembered on this device.
  const remember = (next: Partial<Settings>) => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ input: typing ? "type" : "voice", tone, maxFollowUps, voice, handsFree, lang, ...next }));
    } catch {
      /* not fatal */
    }
  };

  // A new question starts clean.
  useEffect(() => {
    reset();
    try { setSavedId(sessionStorage.getItem(`interview:mock:${questionId}:${applicationId ?? "general"}`)); } catch { setSavedId(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionId, applicationId]);

  useEffect(() => () => { flushProgress(); gen.current += 1; stopListening(); stopSpeaking(); clearSilence(); }, []);

  // Captions, the mic meter and the clock refresh ~10 times a second while in the room.
  useEffect(() => {
    if (!session) return;
    const id = setInterval(() => {
      const a = speechActivity(rmsLevel);
      if (a.speaking && a.text) setCaption({ who: "Interviewer", text: captionWindow(a.text, a.progress) });
      else if (listeningRef.current && (interimRef.current || draftRef.current)) {
        setCaption({ who: "You", text: captionWindow(`${draftRef.current} ${interimRef.current}`.trim(), 1, 14) });
      } else {
        // Silent voice, or between turns: the interviewer's last line stays up, like a
        // caption that has not been replaced yet - otherwise a muted interview has no question.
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
    if (feedback) endRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [feedback]);

  // What the avatar reads every frame - refs, so React never re-renders to animate.
  const getAgentState = (): AgentState =>
    agentState({
      ended: sessionRef.current?.status === "done" && busyRef.current !== "feedback",
      busy: busyRef.current === "turn" || busyRef.current === "feedback" || busyRef.current === "start",
      speaking: speechActivity(rmsLevel).speaking,
      listening: listeningRef.current,
    });
  const getLevel = (): number => {
    const a = speechActivity(rmsLevel);
    if (a.speaking) return a.level;
    return mic.current ? mic.current.level() : 0;
  };

  function reset() {
    gen.current += 1;
    stopListening();
    stopSpeaking();
    voiceFrames.current = [];
    spoken.current = [];
    endedRef.current = false;
    setEndedEarly(false);
    setConfirmDiscard(false);
    pausedRef.current = false;
    setPaused(false);
    pendingLine.current = null;
    sessionIdRef.current = null;
    setSession(null);
    setDraft("");
    setInterim("");
    setBusy(null);
    setError(null);
    setFeedback(null);
    setCaption(null);
    setStartedAt(null);
    clockRef.current = 0;
    setClock(0);
  }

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
    // Detach first: a stopped recognition still delivers its last results into the next answer.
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

  /** This answer's delivery, from the frames so far. Committed only once the answer is accepted. */
  function voiceFor(answer: string): VoiceSummary | null {
    const words = answer.split(/\s+/).filter(Boolean).length;
    return summarizeVoice(voiceFrames.current, VOICE_FRAME_MS, words);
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

  function chooseInputMode(type: boolean) {
    typingRef.current = type;
    setTyping(type);
    if (type) stopListening();
  }

  function editAnswer(value: string) {
    // The visible text, including any correction, becomes the sole draft.
    chooseInputMode(true);
    draftRef.current = value;
    setDraft(value);
  }

  function startListening() {
    if (autoStart && !micAllowed.current) return;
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
      // Every bit of speech pushes the "you've finished" moment back (lib/interview/turn-taking.ts).
      clearSilence();
      if (handsFreeRef.current && turn) armEndOfTurn(endOfTurnMs(`${next} ${live}`.trim(), turn));
    };
    r.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted") setError(`Transcription stopped: ${e.error}.`);
    };
    // Chrome ends recognition after a pause; carry on while we are still listening.
    r.onend = () => {
      if (listeningRef.current) {
        try {
          r.start();
        } catch {
          /* restarting too quickly - the next onend retries */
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
      // Frame times run on across mute/unmute within one answer.
      if (!voiceFrames.current.length) voiceClock.current.start = performance.now();
      voiceClock.current.timer = setInterval(() => {
        if (!mic.current) return;
        voiceFrames.current.push({ t: performance.now() - voiceClock.current.start, ...mic.current.sample() });
      }, VOICE_FRAME_MS);
    });
  }

  /** Say the interviewer's new line; in hands-free mode, listen once it has finished. */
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

  async function start() {
    reset();
    primeAudio(); // inside the click, so the voice can drive the avatar
    setBusy("start");
    const g = gen.current;
    const r = await interviewRequest(startMockAction({ questionId, applicationId, tone, maxFollowUps }));
    if (g !== gen.current) return;
    setBusy(null);
    if (r.error || !r.session || !r.sessionId) return setError(r.error ?? "Could not start.");
    sessionIdRef.current = r.sessionId;
    try { sessionStorage.setItem(`interview:mock:${questionId}:${applicationId ?? "general"}`, r.sessionId); } catch { /* storage unavailable */ }
    setSavedId(r.sessionId);
    setSession(r.session);
    sessionRef.current = r.session;
    setStartedAt(Date.now());
    rememberContext(r.sessionId);
    void interviewerSays(voice ? `${GREETING} ${r.session.turns[0].text}` : r.session.turns[0].text);
  }

  async function send() {
    const s = sessionRef.current;
    const sessionId = sessionIdRef.current;
    const answer = `${draftRef.current} ${interimRef.current}`.trim();
    if (!s || !sessionId || !answer || s.status === "done" || busyRef.current) return;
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
    const r = await interviewRequest(mockTurnAction({ sessionId, answer, turns: s.turns.length, durationSeconds: clockRef.current }));
    if (endedRef.current || g !== gen.current) return; // you left the call while it was thinking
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
        if (!endedRef.current && g === gen.current) void send();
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
    if (v) spoken.current.push(v);
    voiceFrames.current = [];
    setSession(r.session);
    sessionRef.current = r.session;
    const last = r.session.turns[r.session.turns.length - 1];
    if (r.session.status === "done") {
      if (voice) void speak(last.text, lang);
      void getFeedback(r.session);
    } else {
      void interviewerSays(last.text);
    }
  }

  async function getFeedback(s = sessionRef.current) {
    const sessionId = sessionIdRef.current;
    if (!s || !sessionId) return;
    pausedRef.current = true;
    setPaused(true);
    stopListening();
    stopSpeaking();
    setBusy("feedback");
    busyRef.current = "feedback";
    setError(null);
    const answer = s.status === "running" ? `${draftRef.current} ${interimRef.current}`.trim() : undefined;
    const v = answer ? voiceFor(answer) : null;
    const voiceSummary = combineVoice(v ? [...spoken.current, v] : spoken.current);
    const g = gen.current;
    const r = await interviewRequest(mockFeedbackAction({ sessionId, answer: answer || undefined, voice: voiceSummary, durationSeconds: clockRef.current }));
    if (g !== gen.current) return;
    setBusy(null);
    busyRef.current = null;
    if (r.session) {
      setSession(r.session);
      sessionRef.current = r.session;
      clockRef.current = r.session.durationSeconds ?? clockRef.current;
      setClock(clockRef.current);
    }
    if (r.error) return setError(r.error);
    if (answer) setDraft("");
    try { sessionStorage.removeItem(`interview:mock:${questionId}:${applicationId ?? "general"}`); } catch { /* storage unavailable */ }
    setSavedId(null);
    if (v) spoken.current.push(v);
    voiceFrames.current = [];
    setFeedback(r);
  }

  /** Hold everything still: no voice, no mic, no auto-send, no clock. What you had said is kept. */
  function pause() {
    if (pausedRef.current || sessionRef.current?.status !== "running") return;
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

  /** Delete the owned server-side session before reporting that it was discarded. */
  async function discard() {
    setBusy("turn");
    const id = sessionIdRef.current;
    const r = id ? await interviewRequest<{ error?: string }>(discardMockAction({ sessionId: id }).then(() => ({}))) : {};
    setBusy(null);
    if (r.error) { setConfirmDiscard(false); setError(r.error); return; }
    reset();
    try { sessionStorage.removeItem(`interview:mock:${questionId}:${applicationId ?? "general"}`); } catch { /* storage unavailable */ }
    setSavedId(null);
    onClose();
  }

  /**
   * Leave the call. Always works: the voice and mic stop at once and the call closes. With
   * enough said you get feedback; with too little, the page says so instead of erroring.
   */
  async function end() {
    const s = sessionRef.current;
    const id = sessionIdRef.current;
    if (!s || !id || busyRef.current !== null) return;
    const pending = `${draftRef.current} ${interimRef.current}`.trim();
    endedRef.current = true;
    pausedRef.current = false;
    setPaused(false);
    pendingLine.current = null;
    stopListening();
    stopSpeaking();
    clearSilence();
    if (canScore(s, pending)) {
      setBusy(null);
      busyRef.current = null;
      void getFeedback(s);
      return;
    }
    setBusy("turn");
    busyRef.current = "turn";
    const r = await interviewRequest(endMockAction({ sessionId: id, answer: pending, turns: s.turns.length, durationSeconds: clockRef.current }));
    setBusy(null);
    busyRef.current = null;
    if (r.error || !r.session) { endedRef.current = false; setError(r.error ?? "Could not end the interview. Try again."); return; }
    const closed = r.session;
    setClock(closed.durationSeconds ?? clockRef.current);
    setSession(closed);
    sessionRef.current = closed;
    setDraft("");
    setInterim("");
    try { sessionStorage.removeItem(`interview:draft:${id}`); } catch { /* transcript is saved server-side */ }
    setBusy(null);
    busyRef.current = null;
    setEndedEarly(true);
  }

  const settingsPanel = (
    <div className={ui.settings} id="mock-settings">
      <label className={ui.toggle}>
        Interviewer
        <select
          className={ui.input}
          value={tone}
          onChange={(e) => {
            setTone(e.target.value as Tone);
            remember({ tone: e.target.value as Tone });
          }}
          aria-label="Interviewer style"
        >
          {TONES.map((t) => (
            <option key={t} value={t}>
              {TONE_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      <label className={ui.toggle}>
        Follow-ups
        <select
          className={ui.input}
          value={maxFollowUps}
          onChange={(e) => {
            setMaxFollowUps(Number(e.target.value));
            remember({ maxFollowUps: Number(e.target.value) });
          }}
          aria-label="Most follow-up questions"
        >
          {Array.from({ length: MAX_FOLLOW_UPS - MIN_FOLLOW_UPS + 1 }, (_, i) => MIN_FOLLOW_UPS + i).map((n) => (
            <option key={n} value={n}>
              {n === 0 ? "none (one answer)" : `up to ${n}`}
            </option>
          ))}
        </select>
      </label>
      <label className={ui.toggle}>
        Accent
        <select
          className={ui.input}
          value={lang}
          onChange={(e) => {
            setLang(e.target.value);
            remember({ lang: e.target.value });
          }}
          aria-label="Accent"
        >
          {LANGS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <label className={ui.toggle}>
        <input
          type="checkbox"
          checked={voice}
          onChange={(e) => {
            setVoice(e.target.checked);
            remember({ voice: e.target.checked });
          }}
        />{" "}
        Interviewer speaks
      </label>
      {canListen && (
        <label className={ui.toggle}>
          <input
            type="checkbox"
            checked={handsFree}
            onChange={(e) => {
              setHandsFree(e.target.checked);
              remember({ handsFree: e.target.checked });
            }}
          />{" "}
          Hands-free
        </label>
      )}
    </div>
  );

  // ---- downloads: Markdown, for keeping or for a local model ------------------------------
  function save(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const today = () => new Date().toISOString().slice(0, 10);
  function downloadTranscript() {
    if (!session) return;
    save(reportFileName(questionText, today(), "transcript"), transcriptMarkdown({ question: questionText, date: today(), session }));
  }
  function downloadReport() {
    if (!session || !feedback?.scores) return;
    save(
      reportFileName(questionText, today(), "report"),
      reportMarkdown({
        question: questionText,
        date: today(),
        model: feedback.model,
        overall: feedback.overall,
        scores: feedback.scores,
        strengths: feedback.strengths,
        improvements: feedback.improvements,
        saidNotWritten: feedback.saidNotWritten,
        comparison: feedback.comparison ?? null,
        followUps: feedback.followUps?.map((f) => ({ label: PROBE_LABEL[f.probe], verdict: VERDICT_LABEL[f.verdict], note: f.note })),
        fillers: feedback.fillers,
        delivery: feedback.voice ? deliveryNotes(feedback.voice, {}).map((n) => n.text) : [],
        session: feedback.session ?? session,
      }),
    );
  }

  function rememberContext(id: string) {
    try { if (userId) localStorage.setItem(lastPracticeKey(userId), JSON.stringify({ kind: "question", questionId, applicationId: applicationId ?? null })); } catch { /* optional */ }
    if (autoStart) {
      const query = new URLSearchParams(window.location.search);
      query.set("launch", "resume"); query.set("session", id);
      window.history.replaceState(null, "", `/app/interview?${query}`);
    }
  }
  async function resumeSaved(id = savedId) {
    if (!id) return;
    setBusy("start"); setError(null);
    const r = await interviewRequest(resumeMockAction({ sessionId: id, questionId, applicationId }));
    setBusy(null);
    if (r.error || !r.session) return setError(r.error ?? "Could not resume.");
    sessionIdRef.current = id;
    setSavedId(id); rememberContext(id);
    setSession(r.session); sessionRef.current = r.session;
    clockRef.current = r.session.durationSeconds ?? 0;
    setClock(clockRef.current);
    setStartedAt(Date.now() - clockRef.current * 1000);
    setEndedEarly(r.session.status === "done" && !canScore(r.session));
    if (r.session.status === "running") {
      try {
        const localClock = Number(sessionStorage.getItem(`interview:clock:${id}`));
        if (Number.isFinite(localClock) && localClock >= 0 && localClock <= 604800) {
          clockRef.current = Math.max(clockRef.current, localClock);
          setClock(clockRef.current);
          setStartedAt(Date.now() - clockRef.current * 1000);
        }
        setDraft(sessionStorage.getItem(`interview:draft:${id}`) ?? "");
      } catch { /* storage unavailable */ }
    }
  }
  useEffect(() => {
    if (!autoStart || !preferencesReady || joined.current) return;
    joined.current = true;
    const previous = params.get("view") === "prepare" ? savedId : null;
    if (resumeId || previous) void resumeSaved(resumeId ?? previous!); else void start();
    // Join once; replacing the URL with its durable session ID is not a second start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, preferencesReady]);
  function saveAndLeave() {
    const keep = `${draftRef.current} ${interimRef.current}`.trim();
    try {
      if (sessionIdRef.current) {
        sessionStorage.setItem(`interview:draft:${sessionIdRef.current}`, keep);
        sessionStorage.setItem(`interview:clock:${sessionIdRef.current}`, String(clockRef.current));
      }
    } catch { setError("Your unfinished answer could not be kept. Copy it before leaving."); return; }
    draftRef.current = keep;
    setDraft(keep);
    stopListening(); stopSpeaking(); onClose();
  }

  useEffect(() => {
    const id = sessionIdRef.current;
    if (!id || session?.status !== "running") return;
    const timer = setTimeout(() => {
      try { sessionStorage.setItem(`interview:draft:${id}`, `${draft} ${interim}`.trim()); } catch { /* Save & leave reports unavailable storage. */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [session, draft, interim]);

  function flushProgress() {
    const id = sessionIdRef.current;
    if (!id || sessionRef.current?.status !== "running") return;
    try {
      sessionStorage.setItem(`interview:draft:${id}`, `${draftRef.current} ${interimRef.current}`.trim());
      sessionStorage.setItem(`interview:clock:${id}`, String(clockRef.current));
    } catch { /* The explicit leave control reports unavailable storage. */ }
  }

  useEffect(() => {
    window.addEventListener("pagehide", flushProgress);
    // The main cleanup flushes before stopping speech clears the interim words.
    return () => window.removeEventListener("pagehide", flushProgress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sessionIdRef.current || session?.status !== "running") return;
    try { sessionStorage.setItem(`interview:clock:${sessionIdRef.current}`, String(clock)); } catch { /* Save & leave reports storage failures. */ }
  }, [session?.status, clock]);

  if (!session && autoStart) return <div className={styles.room} data-interview-room=""><h1>{context}</h1><p role={error ? "alert" : "status"}>{error ?? "Joining interview…"}</p>{error && <button type="button" className={ui.btn} disabled={busy !== null} onClick={() => void (resumeId ? resumeSaved(resumeId) : start())}>Retry joining</button>}<button type="button" className={ui.textBtn} onClick={onClose}>Back to Interview</button></div>;
  if (!session) return <Dialog title="Practise question" onClose={onClose}>
    <p>{questionText}</p>
    <label className={ui.toggle}>Your answers<select className={ui.input} value={typing ? "type" : "voice"} onChange={(e) => chooseInputMode(e.target.value === "type")}><option value="type">Type</option><option value="voice" disabled={!canListen}>Voice{!canListen ? " (unavailable)" : ""}</option></select></label>
    {settingsPanel}
    {!typing && <p className={ui.sub}>Voice transcription uses your browser’s speech service. Turn off hands-free to inspect and edit words before sending.</p>}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" className={ui.btn} onClick={onClose}>Cancel</button><button type="button" className={ui.btn} data-primary="" disabled={busy !== null} onClick={() => void (savedId ? resumeSaved() : start())}>{busy ? "Joining…" : savedId ? "Resume interview" : "Start interview"}</button></footer>
  </Dialog>;

  // ---- the room ----------------------------------------------------------------------
  const done = session.status === "done";
  const live = agentState({ ended: done && busy !== "feedback", busy: busy !== null, speaking, listening });
  const followUps = session.turns.filter((t) => t.probe).length;
  const hasAnswer = Boolean(`${draft}${interim}`.trim());

  return (
    <div className={styles.room}>
      <div className={styles.roomHead}><div><b>{context}</b><p>Single-question mock · {fmt(clock)}</p></div><button type="button" className={ui.textBtn} disabled={busy !== null} onClick={() => { if (done) onClose(); else if (directLanding) saveAndLeave(); else { pause(); setLeaveOpen(true); } }}>{done ? directLanding ? "Back to Interview" : "Back to prepare" : directLanding ? "Pause & leave" : "Leave"}</button></div>
      <div className={styles.roomHead}><span className={ui.sub}>Question with follow-ups</span><span role="status" className={ui.sub}>{busy === "turn" ? "Saving answer…" : error ? (done ? "Feedback unavailable" : sendFailed ? "Not synced · retry below" : "Needs attention") : hasAnswer ? "Answer not sent" : "Sent answers saved"}</span></div>
      <div className={styles.roomStage} data-state={live}>
        <InterviewAvatar getState={getAgentState} getLevel={getLevel} label={`AI interviewer, ${STATE_LABEL[live].toLowerCase()}`} />
        <div className={styles.roomStatus}><b>AI interviewer</b><span aria-live="polite">{busy === "feedback" ? "Writing feedback…" : paused && !done ? "Paused" : STATE_LABEL[live]}</span></div>
        <p className={styles.caption}>{caption?.who === "Interviewer" ? caption.text : [...session.turns].reverse().find((t) => t.role === "interviewer")?.text}</p>
      </div>
      {!done && <div className={styles.answer}>
        <div className={styles.roomHead}><b>Your answer</b><div className={ui.segmented}><button type="button" className={ui.segment} aria-pressed={typing} onClick={() => editAnswer(`${draftRef.current} ${interimRef.current}`.trim())}>Type</button><button type="button" className={ui.segment} aria-pressed={!typing} disabled={!canListen || busy !== null} onClick={() => { micAllowed.current = true; chooseInputMode(false); startListening(); }}>Voice</button></div></div>
        <textarea className={ui.answerBox} value={interim ? `${draft} ${interim}`.trim() : draft} onChange={(e) => editAnswer(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }} placeholder="Answer as you would in an interview." aria-label="Your answer" disabled={busy !== null} />
        {!typing && <button type="button" className={ui.textBtn} onClick={listening ? stopListening : startListening} disabled={busy !== null}>{listening ? "Stop microphone" : "Start microphone"}</button>}
        <div className={styles.roomControls}><button type="button" className={ui.textBtn} disabled={busy !== null} onClick={() => { pause(); setEndOpen(true); }}>End & review</button><button type="button" className={ui.btn} data-primary="" disabled={busy !== null || !hasAnswer} onClick={() => void send()}>{busy === "turn" ? "Sending…" : sendFailed ? "Retry answer" : "Send answer"}</button></div>
      </div>}
      {!done && <button type="button" className={ui.textBtn} aria-expanded={showTranscript} onClick={() => setShowTranscript((t) => !t)}>{showTranscript ? "Hide transcript" : "Show transcript"}</button>}
      {leaveOpen && <Dialog title="Leave this session?" onClose={() => { setLeaveOpen(false); unpause(); }}><p>Sent answers are saved. Save & leave also keeps your unfinished answer on this browser.</p><footer><button type="button" className={ui.btn} onClick={() => { setLeaveOpen(false); unpause(); }}>Keep going</button><button type="button" className={ui.btn} onClick={() => { setLeaveOpen(false); setConfirmDiscard(true); }}>Discard session</button><button type="button" className={ui.btn} data-primary="" onClick={saveAndLeave}>Save & leave</button></footer></Dialog>}
      {confirmDiscard && <Dialog title="Discard session?" onClose={() => { setConfirmDiscard(false); unpause(); }}><p>This deletes the session without feedback.</p><footer><button type="button" className={ui.btn} onClick={keepGoing}>Keep going</button><button type="button" className={ui.btn} data-danger="" onClick={discard}>Discard session</button></footer></Dialog>}
      {endOpen && <Dialog title="End & review?" onClose={() => { setEndOpen(false); unpause(); }}><p>{hasAnswer ? "Your unfinished answer will be included in the review." : "Review the answers you gave. With no answers, leave without a score."}</p><footer><button type="button" className={ui.btn} onClick={() => { setEndOpen(false); unpause(); }}>Keep going</button><button type="button" className={ui.btn} data-primary="" onClick={() => { setEndOpen(false); end(); }}>End & review</button></footer></Dialog>}
      {error && <p className={ui.warn}>{error}</p>}

      {/* After the call: the transcript and the downloads sit right under the stage, before the
          feedback, so what they open is next to where you clicked. */}
      {(done || feedback?.scores) && (
        <div className={ui.debriefBar}>
          <button className={ui.btn} type="button" aria-expanded={showTranscript} onClick={() => setShowTranscript((t) => !t)}>
            {showTranscript ? "Hide transcript" : "Show transcript"}
          </button>
          <span className={ui.callBarGap} />
          <button className={ui.textBtn} type="button" onClick={downloadTranscript}>
            Download transcript
          </button>
          {feedback?.scores && (
            <button className={ui.textBtn} type="button" onClick={downloadReport}>
              Download report
            </button>
          )}
        </div>
      )}

      {showTranscript && (
        <ol className={ui.transcript} aria-label="Transcript">
          {session.turns.map((t, i) => (
            <li key={i} className={ui.turn} data-role={t.role}>
              <span className={ui.turnWho}>
                {t.role === "interviewer" ? "Interviewer" : "You"}
                {t.probe ? ` · ${PROBE_LABEL[t.probe]}` : ""}
              </span>
              <p>{t.text}</p>
            </li>
          ))}
        </ol>
      )}

      <div ref={endRef} />
      {feedback?.scores ? (
        <>
          <div className={styles.focus}><h3>{feedback.improvements?.[0] ?? "Review your strongest next step."}</h3><p className={ui.sub}>AI practice feedback · not a hiring prediction</p><button type="button" className={ui.btn} data-primary="" onClick={onClose}>Retry question</button></div>
          <details className={ui.debriefMore}><summary>Scores and feedback</summary><ScoreCard result={feedback} /></details>
          {feedback.comparison &&
            feedback.comparison.covered.length + feedback.comparison.missed.length + feedback.comparison.different.length > 0 && (
              <details className={ui.debriefMore}>
                <summary>
                  Against the model answer
                  <span className={ui.sectionMeta}>
                    {[
                      `${feedback.comparison.covered.length} covered`,
                      `${feedback.comparison.missed.length} missed`,
                      feedback.comparison.different.length ? `${feedback.comparison.different.length} said differently` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </summary>
                <ul className={ui.debriefList}>
                  {feedback.comparison.covered.map((x) => (
                    <li key={`c-${x}`}>
                      <span className={ui.tag} data-tone="good">Covered</span> {x}
                    </li>
                  ))}
                  {feedback.comparison.missed.map((x) => (
                    <li key={`m-${x}`}>
                      <span className={ui.tag} data-tone="attention">Missed</span> {x}
                    </li>
                  ))}
                  {feedback.comparison.different.map((x) => (
                    <li key={`d-${x}`}>
                      <span className={ui.tag} data-tone="mid">Said differently</span> {x}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          {feedback.followUps && feedback.followUps.length > 0 && (
            <details className={ui.debriefMore}>
              <summary>
                How you handled the follow-ups
                <span className={ui.sectionMeta}>
                  {feedback.followUps.filter((f) => f.verdict === "held").length} of {feedback.followUps.length} held up
                </span>
              </summary>
              <ul className={ui.debriefList}>
                {feedback.followUps.map((f) => (
                  <li key={f.probe}>
                    <span className={ui.tag} data-tone={f.verdict === "held" ? "good" : f.verdict === "weak" ? "attention" : "mid"}>
                      {PROBE_LABEL[f.probe]}: {VERDICT_LABEL[f.verdict]}
                    </span>{" "}
                    {f.note}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {((feedback.fillers && feedback.fillers.words > 0) || feedback.voice) && (
            <details className={ui.debriefMore}>
              <summary>
                Fillers and delivery
                {feedback.fillers && feedback.fillers.words > 0 && (
                  <span className={ui.sectionMeta}>
                    {feedback.fillers.per100} fillers per 100 words
                    {feedback.fillers.per100 > FILLERS_PER_100_LIMIT ? ", too many" : ", clean"}
                  </span>
                )}
              </summary>
              <ul className={ui.debriefList}>
                {feedback.fillers && feedback.fillers.words > 0 && (
                  <li>
                    {feedback.fillers.total} in {feedback.fillers.words} words
                    {Object.keys(feedback.fillers.counts).length > 0 &&
                      `: ${Object.entries(feedback.fillers.counts)
                        .sort((a, b) => b[1] - a[1])
                        .map(([w, n]) => `“${w}” ×${n}`)
                        .join(", ")}`}
                    {feedback.fillers.repeats.length > 0 && `. Repeated: ${feedback.fillers.repeats.join(", ")}`}.{" "}
                    {feedback.fillers.per100 > FILLERS_PER_100_LIMIT ? "Pause instead of filling the gap." : "Keep it like that."}
                  </li>
                )}
                {feedback.voice && deliveryNotes(feedback.voice, {}).map((n) => <li key={n.kind}>{n.text}</li>)}
              </ul>
              <p className={ui.sub}>
                Speech-to-text drops some fillers, so the real count is usually higher. Delivery is measured in your browser;
                only the numbers are sent, never your voice.
              </p>
            </details>
          )}
        </>
      ) : endedEarly ? (
        <div className={ui.callout}>
          <p>Interview ended. There wasn't enough said to give feedback - a few full sentences is enough next time.</p>
          <div className={ui.actions}>
            <button className={ui.btn} data-primary="" type="button" onClick={start}>
              Try again
            </button>
          </div>
        </div>
      ) : (
        done &&
        busy !== "feedback" && (
          <div className={ui.actions}>
            <button className={ui.btn} data-primary="" type="button" onClick={() => void getFeedback()}>
              {error ? "Try feedback again" : "Get my feedback"}
            </button>
            <button className={ui.btn} type="button" onClick={start}>
              Start over
            </button>
          </div>
        )
      )}
    </div>
  );
}
