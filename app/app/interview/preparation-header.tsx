"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { PrepEntry } from "@/lib/interview/prep";
import ui from "../ui.module.css";
import styles from "./workspace.module.css";

export function PreparationHeader({ entries, prep, roles, applicationId }: { entries: PrepEntry[]; prep: string; roles: { id: string; role: string }[]; applicationId: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const navigate = (url: string) => { if (window.dispatchEvent(new CustomEvent("interview:navigate", { detail: url, cancelable: true }))) router.push(url); };
  const base = new URLSearchParams({ prep });
  if (applicationId) base.set("application", applicationId);
  return <div className={styles.context} data-prep-chrome="">
    <label className={styles.chooser}><span>Preparing for</span>
      <select className={ui.input} value={prep} onChange={(e) => navigate(`/app/interview?prep=${encodeURIComponent(e.target.value)}`)}>
        <option value="general">General practice</option>
        {entries.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.name}</option>)}
      </select>
    </label>
    {roles.length > 1 && <label className={styles.chooser}><span>Role</span><select className={ui.input} value={applicationId ?? ""} onChange={(e) => navigate(`/app/interview?${new URLSearchParams({ prep, application: e.target.value })}`)}><option value="" disabled>Choose a role</option>{roles.map((role) => <option key={role.id} value={role.id}>{role.role}</option>)}</select></label>}
    <nav className={ui.segmented} aria-label="Interview workspace">
      <Link className={ui.pill} href={`/app/interview?${base}`} aria-current={params.get("view") !== "history" ? "page" : undefined}>Prepare</Link>
      <Link className={ui.pill} href={`/app/interview?${base}&view=history`} aria-current={params.get("view") === "history" ? "page" : undefined}>Past sessions</Link>
    </nav>
  </div>;
}
