"use client";

import { useActionState } from "react";
import { saveOutcome, type OutcomeState } from "../../actions";
import { OUTCOME, type ClosedBy, type Outcome } from "@/lib/outcomes/outcome";
import ui from "../../ui.module.css";
import s from "./application.module.css";

const CLOSED_BY_LABEL: Record<ClosedBy, string> = { me: "I did", them: "They did", nobody: "Nobody: it went quiet" };

/** What happened, in the user's words (V1). Shown once an application is closed. */
export function OutcomeForm({ applicationId, initial, stages }: { applicationId: string; initial: Outcome; stages: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState<OutcomeState, FormData>(saveOutcome.bind(null, applicationId), { values: initial });
  const v = state.values;
  return (
    <form action={action} className={s.outcome} key={state.savedAt}>
      <div className={s.fieldRow}>
        <label className={s.field}>
          <span className={s.label}>Stage it reached</span>
          <select name="reachedStage" className={ui.input} defaultValue={v.reachedStage ?? ""}>
            <option value="">Not sure</option>
            {stages.map((st) => <option key={st.value} value={st.value}>{st.label}</option>)}
          </select>
        </label>
        <label className={s.field}>
          <span className={s.label}>Who ended it</span>
          <select name="closedBy" className={ui.input} defaultValue={v.closedBy}>
            {(Object.keys(CLOSED_BY_LABEL) as ClosedBy[]).map((c) => <option key={c} value={c}>{CLOSED_BY_LABEL[c]}</option>)}
          </select>
        </label>
      </div>
      <label className={s.field}>
        <span className={s.label}>Notes: what went well, what you would change</span>
        <textarea name="notes" className={ui.input} rows={4} maxLength={OUTCOME.maxNoteChars} defaultValue={v.notes} />
      </label>
      <div className={s.outcomeFoot}>
        {state.error && <p role="alert" className={s.readError}>{state.error}</p>}
        {state.savedAt && !state.error && <p role="status" className={ui.sub}>Saved.</p>}
        <button type="submit" className={ui.btn} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}
