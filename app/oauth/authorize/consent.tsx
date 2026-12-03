"use client";

import { useActionState, useState } from "react";
import { decideAction, type ConsentState } from "./actions";
import styles from "./authorize.module.css";

export function Consent({ request, canWrite }: { request: Record<string, string>; canWrite: boolean }) {
  const [state, action, pending] = useActionState<ConsentState, FormData>(decideAction, {});
  // Controlled: a failed attempt re-renders the form and must keep the user's choice.
  const [access, setAccess] = useState<"read" | "write">(canWrite ? "write" : "read");
  return (
    <form action={action} className={styles.form}>
      {Object.entries(request).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <fieldset className={styles.access}>
        <legend>What it may do</legend>
        <label><input type="radio" name="access" value="read" checked={access === "read"} onChange={() => setAccess("read")} /> Read your job search</label>
        {canWrite && <label><input type="radio" name="access" value="write" checked={access === "write"} onChange={() => setAccess("write")} /> Read and make changes</label>}
      </fieldset>
      {state.error && <p role="alert" className={styles.error}>{state.error}</p>}
      <div className={styles.buttons}>
        <button type="submit" name="decision" value="deny" className={styles.cancel} disabled={pending}>Cancel</button>
        <button type="submit" name="decision" value="allow" className={styles.allow} disabled={pending}>{pending ? "Connecting…" : "Allow"}</button>
      </div>
    </form>
  );
}
