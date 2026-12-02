"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigationGuard } from "../navigation-guard";
import { Dialog } from "./dialog";
import ui from "../ui.module.css";
import { useRouter } from "next/navigation";

interface Draft {
  dirty: boolean;
  save: () => Promise<boolean>;
  discard: () => void;
}

const Drafts = createContext<{ register: (id: string, draft: Draft | null) => void; practise: (href: string) => Promise<void>; saving: boolean; error: string | null } | null>(null);

/** One guard for all mounted materials, outside panels that may be hidden. */
export function QuestionDrafts({ children }: { children: ReactNode }) {
  const router = useRouter();
  const drafts = useRef(new Map<string, Draft>());
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const register = useCallback((id: string, draft: Draft | null) => {
    if (draft) drafts.current.set(id, draft);
    else drafts.current.delete(id);
    setDirty([...drafts.current.values()].some((d) => d.dirty));
  }, []);
  useNavigationGuard(dirty, (next) => { setError(null); setLeaving(() => next); }, { formSelector: "[data-answer-editor]", navigateEvent: "interview:navigate" });

  async function saveAndContinue() {
    setSaving(true);
    for (const draft of [...drafts.current.values()]) {
      if (draft.dirty && !(await draft.save())) {
        setError("Could not save all changes. Your drafts are still here; try again.");
        setSaving(false);
        return;
      }
    }
    setSaving(false);
    setLeaving(null);
    leaving?.();
  }

  async function practise(href: string) {
    if (saving) return;
    setSaving(true); setError(null);
    try {
      for (const draft of drafts.current.values()) if (draft.dirty && !(await draft.save())) {
        setError("Could not save your changes. Your drafts are still here; try again before practising.");
        return;
      }
      router.push(href);
    } finally { setSaving(false); }
  }
  return <Drafts.Provider value={{ register, practise, saving, error }}>
    {children}
    {leaving && <Dialog title="Save your changes?" onClose={() => { if (!saving) setLeaving(null); }}>
      <p>Your question materials have unsaved edits.</p>
      <footer>
        <button type="button" className={ui.btn} disabled={saving} onClick={() => setLeaving(null)}>Keep editing</button>
        <button type="button" className={ui.btn} disabled={saving} onClick={() => { for (const draft of drafts.current.values()) if (draft.dirty) draft.discard(); setLeaving(null); leaving(); }}>Discard edits</button>
        <button type="button" className={ui.btn} data-primary="" disabled={saving} onClick={() => void saveAndContinue()}>{saving ? "Saving…" : "Save & continue"}</button>
      </footer>
      {error && <p role="alert">{error}</p>}
    </Dialog>}
  </Drafts.Provider>;
}

/** Register current draft operations without resubscribing on every keystroke. */
export function useQuestionDraft(id: string, dirty: boolean, save: () => Promise<boolean>, discard: () => void) {
  const register = useContext(Drafts)?.register;
  const actions = useRef({ save, discard });
  useEffect(() => { actions.current = { save, discard }; });
  useEffect(() => {
    register?.(id, { dirty, save: () => actions.current.save(), discard: () => actions.current.discard() });
    return () => register?.(id, null);
  }, [register, id, dirty]);
}

/** Notes are optional, but starting from edited notes saves them before joining the room. */
export function SaveAndPractise({ href }: { href: string }) {
  const context = useContext(Drafts);
  return <div><button type="button" className={ui.btn} data-primary="" disabled={context?.saving} onClick={() => void context?.practise(href)}>{context?.saving ? "Saving…" : "Practise question"}</button>{context?.error && <p role="alert">{context.error}</p>}</div>;
}
