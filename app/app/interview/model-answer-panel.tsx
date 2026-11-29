"use client";

import { useRef, useState } from "react";
import { saveModelAnswerAction, type ModelAnswerState } from "../actions";
import type { ModelAnswer } from "@/lib/interview/model-answer";
import ui from "../ui.module.css";
import { interviewRequest } from "./request";
import { useQuestionDraft } from "./question-drafts";

/**
 * The model answer for one question: read it, close it, then answer in your own words -
 * the mock debrief compares the two. It comes from your agent, from "Rewrite as model
 * answer" on your notes, or from you; editing it here makes it yours, and an agent then
 * leaves it alone.
 */
export function ModelAnswerPanel({ questionId, answer }: { questionId: string; answer: ModelAnswer | null }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(answer?.text ?? "");
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<ModelAnswerState | null>(null);
  const [saving, setSaving] = useState(false);
  const discard = () => { setText(answer?.text ?? ""); setEditing(false); };
  async function persist(fd: FormData): Promise<boolean> {
    if (!text.trim()) { setState({ error: "Write a model answer before saving." }); return false; }
    setSaving(true);
    const r = await interviewRequest(saveModelAnswerAction(null, fd));
    if (r.saved) setEditing(false);
    setState(r);
    setSaving(false);
    return Boolean(r.saved);
  }
  const save = async (fd: FormData) => { await persist(fd); };
  useQuestionDraft("model", editing && text !== (answer?.text ?? ""), () => persist(new FormData(form.current!)), discard);

  if (!answer && !editing) {
    return (
      <p className={ui.answerHelp}>
        No model answer yet. Write your notes below and choose &ldquo;Rewrite as model answer&rdquo;, or{" "}
        <button type="button" className={ui.linkBtn} onClick={() => setEditing(true)}>
          write one yourself
        </button>
        .
      </p>
    );
  }

  // The toggle that opens this lives in the question's aid row (behavioural-view.tsx).
  return (
    <>
      {editing ? (
        <form ref={form} className={ui.stack} action={save} data-dirty={text !== (answer?.text ?? "")} data-answer-editor="">
          <input type="hidden" name="questionId" value={questionId} />
          <textarea name="modelAnswer" className={ui.answerBox} value={text} onChange={(e) => setText(e.target.value)} aria-label="Model answer" />
          <div className={ui.editorFoot}>
            <button className={ui.btn} data-primary="" type="submit" disabled={saving || !text.trim() || text === answer?.text}>
              {saving ? "Saving…" : "Save model answer"}
            </button>
            <button className={ui.btn} type="button" onClick={() => { setText(answer?.text ?? ""); setEditing(false); }}>
              Cancel
            </button>
            {state?.error && <span className={ui.warn}>{state.error}</span>}
          </div>
        </form>
      ) : (
        <>
          <p className={ui.answerHelp}>Read it, close it, then answer in your own words: the feedback compares the two.</p>
          {/* The answer itself, framed so it is clear where it starts and ends; every line break is a paragraph. */}
          <blockquote className={ui.answerCard} aria-label="Model answer">
            {answer!.text
              .split(/\n+/)
              .map((para) => para.trim())
              .filter(Boolean)
              .map((para, i) => (
                <p key={i}>{para}</p>
              ))}
          </blockquote>
          <div className={ui.editorFoot}>
            <button className={ui.textBtn} type="button" onClick={() => { setText(answer?.text ?? ""); setEditing(true); }}>
              Edit model answer
            </button>
            {state?.saved && <span className={ui.sub}>Saved.</span>}
          </div>
        </>
      )}
    </>
  );
}
