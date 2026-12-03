"use client";

import { useActionState, useEffect, useState } from "react";
import { draftFirstMessageAction, type DraftMessageState } from "./actions";
import ui from "../ui.module.css";
import s from "./network.module.css";

const ISSUE: Record<NonNullable<DraftMessageState["issues"]>[number]["kind"], string> = {
  "banned-word": "Hype words to cut",
  number: "Numbers you did not give",
  length: "Too long",
};

/** Draft a first message to one person from the ask typed here. The draft is yours to edit and send; nothing is sent or saved. */
export function DraftMessage({ contactId, name }: { contactId: string; name: string }) {
  const [state, action, pending] = useActionState(draftFirstMessageAction.bind(null, contactId), { ask: "" });
  const [copied, setCopied] = useState(false);
  // The editor's text lives here so a failed "Draft again" keeps the draft and the user's edits.
  const [text, setText] = useState("");
  const [issues, setIssues] = useState<DraftMessageState["issues"]>([]);
  useEffect(() => {
    if (!state.draft) return;
    setText(state.draft);
    setIssues(state.issues ?? []);
  }, [state]);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className={s.draft}>
      <form action={action} className={s.draftForm}>
        <label className={s.field} data-wide="">
          <span>First message: what do you want to ask?</span>
          <input className={ui.input} name="ask" defaultValue={state.ask} maxLength={300} placeholder="15 minutes about how the payments team works" required aria-label={`What you want to ask ${name}`} />
        </label>
        <button className={ui.btn} type="submit" disabled={pending}>
          {pending ? "Drafting…" : text ? "Draft again" : "Draft message"}
        </button>
      </form>
      {state.error && <p className={s.draftError} role="alert">{state.error}</p>}
      {text && (
        <div role="status">
          <textarea className={`${ui.input} ${s.draftText}`} value={text} onChange={(e) => setText(e.target.value)} rows={6} aria-label={`Draft message to ${name}`} />
          {issues?.map((i) => (
            <p key={i.kind} className={s.draftIssue}>{ISSUE[i.kind]}: {i.detail}</p>
          ))}
          <p className={s.hint}>Check it, then send it yourself. Nothing is sent from here.</p>
          <button type="button" className={ui.textBtn} onClick={copy}>
            {copied ? "Copied" : "Copy message"}
          </button>
        </div>
      )}
    </div>
  );
}
