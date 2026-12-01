"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./workspace.module.css";
import ui from "../ui.module.css";

/** Native modal semantics include focus trapping, Escape and focus restoration. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => { dialog?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} className={styles.dialog} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <header><h2>{title}</h2><button type="button" className={ui.textBtn} onClick={onClose} aria-label="Close dialog">Close</button></header>
    {children}
  </dialog>;
}
