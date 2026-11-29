"use client";

import { useActionState, useRef, useState } from "react";
import { useNavigationGuard } from "../navigation-guard";
import { Dialog } from "./dialog";
import { interviewRequest } from "./request";
import { probeStoryAction, rewriteModelAnswerAction, saveAnswerAction, type ModelAnswerState, type ProbeState, type SaveState } from "../actions";
import type { AnswerMode } from "@/lib/repos/answers";
import ui from "../ui.module.css";

export interface EditorInitial {
  mode: AnswerMode;
  body: string;
  situation: string;
  task: string;
  action: string;
  result: string;
}

/**
 * Your written answer to one question. Two ways to write it - a blank box for thinking
 * out loud, or STAR boxes for shaping - and BOTH drafts are always submitted, so
 * switching mode never throws anything away.
 *
 * "Ask an interviewer" returns the follow-ups a real interviewer would ask about what
 * you wrote. It never writes the answer for you (DESIGN.md section 3): probing a draft
 * adds no claim, and a fabricated answer collapses on the first follow-up.
 */
export function AnswerEditor({
  questionId,
  questionText,
  initial,
}: {
  questionId: string;
  questionText: string;
  initial: EditorInitial;
}) {
  const [mode, setMode] = useState<AnswerMode>(initial.mode);
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(initial);
  const [savedDraft, setSavedDraft] = useState(initial);
  const [baseline, setBaseline] = useState(JSON.stringify(initial));
  const dirty = JSON.stringify({ ...draft, mode }) !== baseline;
  const meaningful = (mode === "free" ? draft.body : [draft.situation, draft.task, draft.action, draft.result].join(" ")).trim().length > 0;
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const continuing = useRef<(() => void) | null>(null);
  useNavigationGuard(dirty, (next) => setLeaving(() => next), { formSelector: "[data-answer-editor]", navigateEvent: "interview:navigate" });
  const [saveState, save, saving] = useActionState<SaveState | null, FormData>(async (prev, fd) => {
    const result = await interviewRequest(saveAnswerAction(prev, fd));
    if (result.saved) {
      setBaseline(JSON.stringify({ ...draft, mode }));
      setSavedDraft({ ...draft, mode });
      if (continuing.current) { continuing.current(); continuing.current = null; setLeaving(null); }
    }
    else continuing.current = null;
    return result;
  }, null);
  const [probe, askInterviewer, probing] = useActionState<ProbeState | null, FormData>((prev, fd) => interviewRequest(probeStoryAction(prev, fd)), null);
  const [rewrite, rewriteAsModel, rewriting] = useActionState<ModelAnswerState | null, FormData>(async (prev, fd) => {
    const result = await interviewRequest(rewriteModelAnswerAction(prev, fd));
    if (result.saved) { setBaseline(JSON.stringify({ ...draft, mode })); setSavedDraft({ ...draft, mode }); }
    return result;
  }, null);

  return (
    <form ref={form} className={ui.stack} key={questionId} data-dirty={dirty} data-answer-editor="">
      <input type="hidden" name="questionId" value={questionId} />
      <input type="hidden" name="question" value={questionText} />
      <input type="hidden" name="mode" value={mode} />

      <div className={ui.editorHead}>
        <span className={ui.sub} role="status">{dirty ? "Unsaved changes" : saveState?.saved ? "Saved." : ""}</span>
        <div className={ui.segmented} role="tablist" aria-label="How to write it">
          <button type="button" role="tab" aria-selected={mode === "free"} className={ui.segment} onClick={() => setMode("free")}>
            Freeform
          </button>
          <button type="button" role="tab" aria-selected={mode === "star"} className={ui.segment} onClick={() => setMode("star")}>
            STAR
          </button>
        </div>
      </div>

      {/* Hidden, not unmounted: hidden fields still submit, so the other draft survives. */}
      <div hidden={mode !== "free"} className={ui.stack}>
        <textarea
          name="body"
          className={ui.answerBox}
          value={draft.body}
          onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
          placeholder="Start with the key point. Add a real example you can talk through."
          aria-label="Your answer"
        />
      </div>

      <div hidden={mode !== "star"} className={ui.starGrid}>
        <StarField name="situation" label="Situation" hint="What was going on?" value={draft.situation} onChange={(value) => setDraft((d) => ({ ...d, situation: value }))} />
        <StarField name="task" label="Task" hint="What were you responsible for?" value={draft.task} onChange={(value) => setDraft((d) => ({ ...d, task: value }))} />
        <StarField name="action" label="Action" hint="What did YOU personally do?" value={draft.action} onChange={(value) => setDraft((d) => ({ ...d, action: value }))} />
        <StarField name="result" label="Result" hint="What changed? Use only numbers you can support." value={draft.result} onChange={(value) => setDraft((d) => ({ ...d, result: value }))} />
      </div>

      <div className={ui.editorFoot}>
        <button className={ui.btn} data-primary={dirty ? "" : undefined} type="submit" formAction={save} data-save-answer="" disabled={saving || !dirty}>
          {saving ? "Saving…" : "Save answer"}
        </button>
        <button className={ui.textBtn} type="button" disabled={!dirty || saving} onClick={() => { setDraft(savedDraft); setMode(savedDraft.mode); }}>Discard</button>
        <details className={ui.reveal}><summary>Improve answer</summary>
        <button className={ui.btn} type="submit" formAction={askInterviewer} disabled={probing || !meaningful}>
          {probing ? "Reading your answer…" : "Ask an interviewer"}
        </button>
        <button className={ui.btn} type="submit" formAction={rewriteAsModel} disabled={rewriting || !meaningful} title="Saves your answer, then rewrites it into the model answer using only what you wrote">
          {rewriting ? "Rewriting…" : "Rewrite model answer"}
        </button>
        </details>
        {rewrite?.saved && !rewriting && <span className={ui.sub}>Model answer updated - open it above.</span>}
        {rewrite?.error && <span className={ui.warn}>{rewrite.error}</span>}
        {saveState?.error && <span className={ui.warn}>{saveState.error}</span>}
        {probe?.error && <span className={ui.warn}>{probe.error}</span>}
      </div>
      {leaving && <Dialog title="Save your changes?" onClose={() => setLeaving(null)}><p>Your answer has unsaved edits.</p><footer><button type="button" className={ui.btn} onClick={() => setLeaving(null)}>Keep editing</button><button type="button" className={ui.btn} onClick={() => { setBaseline(JSON.stringify({ ...draft, mode })); leaving(); setLeaving(null); }}>Discard edits</button><button type="button" className={ui.btn} data-primary="" disabled={saving} onClick={() => { continuing.current = leaving; form.current?.requestSubmit(form.current.querySelector<HTMLButtonElement>("[data-save-answer]")!); }}>Save & continue</button></footer>{saveState?.error && <p role="alert">{saveState.error}</p>}</Dialog>}

      {probe?.questions && probe.questions.length > 0 && (
        <div className={ui.callout}>
          <p className={ui.mono}>What an interviewer would ask next</p>
          <ul className={ui.rows}>
            {probe.questions.map((q) => (
              <li key={q} className={ui.row}>
                <p>{q}</p>
              </li>
            ))}
          </ul>
          <p className={ui.sub}>Answer these in your draft. That is what turns a summary into a story.</p>
        </div>
      )}
    </form>
  );
}

function StarField({ name, label, hint, value, onChange }: { name: string; label: string; hint: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className={ui.starField}>
      <span className={ui.starLabel}>
        <b>{label}</b> <span className={ui.sub}>{hint}</span>
      </span>
      <textarea name={name} className={ui.answerBox} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
