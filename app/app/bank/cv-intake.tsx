"use client";

import { useActionState, useEffect, useState } from "react";
import { addRoleAction, readCvAction, saveCvRolesAction, type CvIntakeState, type PointState } from "./actions";
import { CV_INTAKE } from "@/lib/onboarding/cv-intake";
import ui from "../ui.module.css";
import s from "./bank.module.css";

/**
 * Start the bank from a CV: paste the text, check what was read, add it. Only wording that is
 * in the CV is kept, and nothing is stored until the user confirms. A job can also be typed by hand.
 */
export function CvIntake({ empty }: { empty: boolean }) {
  const [read, readAction, reading] = useActionState<CvIntakeState, FormData>(readCvAction, {});
  const [saved, saveAction, saving] = useActionState<CvIntakeState, FormData>(saveCvRolesAction, {});
  const [cv, setCv] = useState("");
  const [picked, setPicked] = useState<boolean[]>([]);
  const [review, setReview] = useState<CvIntakeState | null>(null);

  useEffect(() => {
    if (!read.roles) return;
    setReview(read);
    setPicked(read.roles.map(() => true));
  }, [read]);
  useEffect(() => {
    if (!saved.added) return;
    setReview(null);
    setCv("");
  }, [saved]);

  const roles = review?.roles ?? [];
  const chosen = roles.filter((_, i) => picked[i]);

  return (
    <details className={ui.panel} open={empty}>
      <summary className={s.intakeHead}>
        <b>{empty ? "Start from your CV" : "Add jobs from a CV"}</b>
      </summary>

      {saved.added && (
        <p className={s.intakeNote} role="status">
          Added {saved.added.roles} job{saved.added.roles === 1 ? "" : "s"} and {saved.added.points} point{saved.added.points === 1 ? "" : "s"}.
        </p>
      )}

      {roles.length === 0 ? (
        <form action={readAction} className={s.editorForm}>
          <label className={s.field}>
            <span className={s.fieldLabel}>Paste your CV as text</span>
            <textarea name="cv" className={`${ui.input} ${s.textarea}`} rows={8} maxLength={CV_INTAKE.maxChars} value={cv} onChange={(e) => setCv(e.target.value)} required />
            <span className={s.hint}>Only wording that is in your CV is kept. You check it before anything is added.</span>
          </label>
          {read.error && <p className={s.intakeError} role="alert">{read.error}</p>}
          <div className={s.editorFoot}>
            <button className={ui.btn} type="submit" data-primary={empty ? "" : undefined} disabled={reading}>
              {reading ? "Reading…" : "Read my CV"}
            </button>
          </div>
        </form>
      ) : (
        <form action={saveAction} className={s.editorForm}>
          <input type="hidden" name="roles" value={JSON.stringify(chosen)} />
          <p className={s.hint}>
            Found {roles.length} job{roles.length === 1 ? "" : "s"}. Untick any you do not want.
            {review?.known ? ` ${review.known} already in your experience ${review.known === 1 ? "was" : "were"} skipped.` : ""}
            {review?.dropped ? ` ${review.dropped} item${review.dropped === 1 ? " was" : "s were"} left out because the wording was not in your CV.` : ""}
          </p>
          <ul className={s.intakeRoles}>
            {roles.map((r, i) => (
              <li key={`${r.org}|${r.title}`}>
                <label className={s.intakeRole}>
                  <input type="checkbox" checked={picked[i] ?? false} onChange={(e) => setPicked(picked.map((p, j) => (j === i ? e.target.checked : p)))} />
                  <span>
                    <b>{r.org}</b>
                    <span className={s.hint}> {[r.title, r.dates, `${r.points.length} point${r.points.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span>
                  </span>
                </label>
                {r.points.length > 0 && (
                  <ul className={s.intakePoints}>
                    {r.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {saved.error && <p className={s.intakeError} role="alert">{saved.error}</p>}
          <div className={s.editorFoot}>
            <button type="button" className={ui.textBtn} onClick={() => setReview(null)}>Back</button>
            <button className={ui.btn} type="submit" data-primary="" disabled={saving || chosen.length === 0}>
              {saving ? "Adding…" : `Add ${chosen.length} job${chosen.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </form>
      )}

      {roles.length === 0 && <AddRole />}
    </details>
  );
}

function AddRole() {
  const [state, action, pending] = useActionState<PointState, FormData>(addRoleAction, {});
  const [v, setV] = useState({ org: "", title: "", dates: "" });
  useEffect(() => {
    if (state.saved) setV({ org: "", title: "", dates: "" });
  }, [state.saved]);
  const field = (name: keyof typeof v, label: string, placeholder: string, required = true) => (
    <label className={s.field}>
      <span className={s.fieldLabel}>{label}</span>
      <input className={ui.input} name={name} value={v[name]} onChange={(e) => setV({ ...v, [name]: e.target.value })} placeholder={placeholder} maxLength={name === "dates" ? 60 : 120} required={required} autoComplete="off" />
    </label>
  );
  return (
    <form action={action} className={`${s.editorForm} ${s.intakeManual}`}>
      <span className={s.fieldLabel}>Or add one job by hand</span>
      <div className={s.fieldRow}>
        {field("org", "Where you worked", "Acme Pay")}
        {field("title", "Your title", "Product Manager")}
        {field("dates", "When (optional)", "2021 - 2024", false)}
      </div>
      {state.error && <p className={s.intakeError} role="alert">{state.error}</p>}
      <div className={s.editorFoot}>
        <button className={ui.btn} type="submit" disabled={pending}>{pending ? "Adding…" : "Add job"}</button>
      </div>
    </form>
  );
}
