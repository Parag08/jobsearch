"use client";

import { useActionState, useState } from "react";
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
  const copy = async (text: string) => {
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
          {pending ? "Drafting…" : state.draft ? "Draft again" : "Draft message"}
        </button>
      </form>
      {state.error && <p className={s.draftError} role="alert">{state.error}</p>}
      {state.draft && (
        <div role="status">
          <textarea key={state.draft} className={`${ui.input} ${s.draftText}`} defaultValue={state.draft} rows={6} aria-label={`Draft message to ${name}`} id={`draft-${contactId}`} />
          {state.issues?.map((i) => (
            <p key={i.kind} className={s.draftIssue}>{ISSUE[i.kind]}: {i.detail}</p>
          ))}
          <p className={s.hint}>Check it, then send it yourself. Nothing is sent from here.</p>
          <button type="button" className={ui.textBtn} onClick={() => copy((document.getElementById(`draft-${contactId}`) as HTMLTextAreaElement | null)?.value ?? state.draft!)}>
            {copied ? "Copied" : "Copy message"}
          </button>
        </div>
      )}
    </div>
  );
}
