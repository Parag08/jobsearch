"use client";

import Link from "next/link";
import { createContext, useContext, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { PrepEntry } from "@/lib/interview/prep";
import ui from "../ui.module.css";
import styles from "./workspace.module.css";

const PreparationRouting = createContext({ pending: false, navigate: (_url: string) => {} });

export function PreparationWorkspace({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const navigate = (url: string) => {
    if (window.dispatchEvent(new CustomEvent("interview:navigate", { detail: url, cancelable: true }))) start(() => router.push(url));
  };
  return <PreparationRouting.Provider value={{ pending, navigate }}>{children}</PreparationRouting.Provider>;
}

export function MockLaunchLink({ href, children }: { href: string; children: ReactNode }) {
  const { pending } = useContext(PreparationRouting);
  return <Link href={href} className={ui.btn} data-primary="" data-mock-primary="" aria-disabled={pending} onClick={(event) => { if (pending) event.preventDefault(); }}>{children}</Link>;
}

export function PreparationHeader({ entries, prep, roles, applicationId }: { entries: PrepEntry[]; prep: string; roles: { id: string; role: string }[]; applicationId: string | null }) {
  const { pending, navigate } = useContext(PreparationRouting);
  const params = useSearchParams();
  const base = new URLSearchParams({ prep, view: "prepare" });
  if (applicationId) base.set("application", applicationId);
  return <div className={styles.context} data-prep-chrome="">
    <label className={styles.chooser}><span>Preparing for</span>
      <select className={ui.input} value={prep} disabled={pending} onChange={(e) => navigate(`/app/interview?${new URLSearchParams({ prep: e.target.value, view: "prepare" })}`)}>
        <option value="general">General practice</option>
        {entries.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.name}</option>)}
      </select>
    </label>
    {roles.length > 1 && <label className={styles.chooser}><span>Role</span><select className={ui.input} value={applicationId ?? ""} onChange={(e) => navigate(`/app/interview?${new URLSearchParams({ prep, view: "prepare", application: e.target.value })}`)}><option value="" disabled>Choose a role</option>{roles.map((role) => <option key={role.id} value={role.id}>{role.role}</option>)}</select></label>}
    <nav className={ui.segmented} aria-label="Interview workspace">
      <Link className={ui.pill} href={`/app/interview?${base}`} aria-current={params.get("view") !== "history" ? "page" : undefined}>Prepare</Link>
      <Link className={ui.pill} href={`/app/interview?${new URLSearchParams({ ...Object.fromEntries(base), view: "history" })}`} aria-current={params.get("view") === "history" ? "page" : undefined}>Past sessions</Link>
    </nav>
  </div>;
}
