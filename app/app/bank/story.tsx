"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { Story } from "@/lib/stories/types";
import { STORY_FIELD_MAX } from "@/lib/stories/form";
import { deleteStoryAction, saveStoryAction, type PointState } from "./actions";
import ui from "../ui.module.css";
import s from "./bank.module.css";

const PARTS = [
  { name: "situation", label: "Situation", hint: "What was going on?", required: false },
  { name: "task", label: "Task", hint: "What was yours to do?", required: false },
  { name: "action", label: "Action", hint: "What did you do?", required: true },
  { name: "result", label: "Result", hint: "What changed because of it?", required: true },
] as const;

/** One role's interview stories: each as its four parts, with the form to add another. */
export function Stories({ projectId, role, stories, points }: { projectId: string; role: string; stories: Story[]; points: { id: string; text: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section className={s.stories} aria-label={`Stories from ${role}`}>
      {stories.length > 0 && (
        <>
          <h3 className={s.storiesHead}>Stories · {stories.length}</h3>
          <ul className={s.storyList}>
            {stories.map((story) => (
              <StoryRow key={story.id} story={story} />
            ))}
          </ul>
        </>
      )}
      {open ? (
        <StoryForm projectId={projectId} points={points} onDone={() => setOpen(false)} />
      ) : (
        <button type="button" className={ui.ghostAdd} onClick={() => setOpen(true)} aria-label={`Add a story from ${role}`}>
          <span aria-hidden="true">+</span> Add a story
        </button>
      )}
    </section>
  );
}

function StoryRow({ story }: { story: Story }) {
  const [state, del, deleting] = useActionState<PointState, FormData>(deleteStoryAction, {});
  const [confirming, setConfirming] = useState(false);
  return (
    <li>
      <details className={s.story}>
        <summary>
          <span className={s.storyResult}>{story.result}</span>
          {story.source === "agent" && <span className={s.meta}>From your assistant</span>}
        </summary>
        <dl className={s.storyParts}>
          {PARTS.map((p) => story[p.name] ? (
            <div key={p.name}>
              <dt>{p.label}</dt>
              <dd>{story[p.name]}</dd>
            </div>
          ) : null)}
        </dl>
        {state.error && <p className={s.error} role="alert">{state.error}</p>}
        {confirming ? (
          <form action={del} className={s.confirmActions}>
            <input type="hidden" name="id" value={story.id} />
            <button type="button" className={ui.btn} onClick={() => setConfirming(false)} autoFocus>Keep it</button>
            <button type="submit" className={`${ui.btn} ${s.danger}`} disabled={deleting}>{deleting ? "Deleting…" : "Delete"}</button>
          </form>
        ) : (
          <button type="button" className={s.deleteLink} onClick={() => setConfirming(true)}>Delete story</button>
        )}
      </details>
    </li>
  );
}

function StoryForm({ projectId, points, onDone }: { projectId: string; points: { id: string; text: string }[]; onDone: () => void }) {
  const [state, save, saving] = useActionState<PointState, FormData>(saveStoryAction, {});
  // Controlled: React resets a form after its action, which would wipe a draft the server refused.
  const [text, setText] = useState({ situation: "", task: "", action: "", result: "" });
  const [bulletId, setBulletId] = useState("");
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (state.saved) done.current();
  }, [state.saved]);

  return (
    <div className={s.editor}>
      <form action={save} className={s.editorForm}>
        <input type="hidden" name="projectId" value={projectId} />
        <p className={s.hint}>In your own words. Nothing is added or rewritten.</p>
        {PARTS.map((p, i) => (
          <label key={p.name} className={s.field}>
            <span className={s.fieldLabel}>{p.label} · {p.hint}</span>
            <textarea name={p.name} className={`${ui.input} ${s.textarea}`} rows={p.required ? 3 : 2} maxLength={STORY_FIELD_MAX} required={p.required} autoFocus={i === 0}
              value={text[p.name]} onChange={(e) => setText({ ...text, [p.name]: e.target.value })} />
          </label>
        ))}
        {points.length > 0 && (
          <label className={s.field}>
            <span className={s.fieldLabel}>Point it backs (optional)</span>
            <select name="bulletId" className={ui.input} value={bulletId} onChange={(e) => setBulletId(e.target.value)}>
              <option value="">None</option>
              {points.map((b) => (
                <option key={b.id} value={b.id}>{b.text.length > 90 ? `${b.text.slice(0, 90)}…` : b.text}</option>
              ))}
            </select>
          </label>
        )}
        {state.error && <p className={s.error} role="alert">{state.error}</p>}
        <div className={s.editorFoot}>
          <span className={s.spacer} />
          <button type="button" className={ui.btn} onClick={onDone}>Cancel</button>
          <button type="submit" className={ui.btn} data-primary disabled={saving}>{saving ? "Saving…" : "Add story"}</button>
        </div>
      </form>
    </div>
  );
}
