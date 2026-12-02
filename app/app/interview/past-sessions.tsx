import Link from "next/link";
import type { Attempt } from "@/lib/repos/answers";
import { ScoreCard } from "./score-card";
import { outOfFive } from "@/lib/interview/score";
import styles from "./workspace.module.css";
import ui from "../ui.module.css";
import type { StoredFullSession } from "@/lib/repos/full-sessions";

export function PastSessions({ fullSessions, attempts, questions, base }: { fullSessions: StoredFullSession[]; attempts: Attempt[]; questions: { id: string; text: string; short?: string }[]; base: Record<string, string> }) {
  const byId = new Map(questions.map((q) => [q.id, q.text]));
  const sharedLabels = new Map(questions.filter((q) => q.id.startsWith("company:")).map((q) => [q.id, q.short ?? "Company question"]));
  const singles = attempts.filter((a) => byId.has(a.questionId));
  const full = fullSessions.filter((s) => s.status === "done");
  return <section className={styles.history} aria-label="Past sessions">
    <h2>Past sessions</h2>
    {!singles.length && !full.length && <p className={ui.sub}>No sessions yet. Practise a question or start a mock when you’re ready.</p>}
    {full.map((h) => <article key={h.id}><div className={styles.roomHead}><b>Full mock · {(h.updatedAt || h.createdAt).slice(0, 10)}</b><span>{h.overall === null ? "Feedback unavailable" : outOfFive(h.overall)}</span></div><p className={ui.sub}>{h.improvements[0] ?? "Your transcript is saved. Open the session to review it or retry feedback."}</p><Link className={ui.textBtn} href={`/app/interview?${new URLSearchParams({ ...base, full: "1", report: h.id })}`}>Review session</Link></article>)}
    {singles.map((a) => <article key={a.id}>
      <div className={styles.roomHead}><b>Single question · {a.createdAt.slice(0, 10) || "Date unavailable"}</b><span>{outOfFive(a.overall)}</span></div>
      <p>{sharedLabels.has(a.questionId) ? `Shared company practice · ${sharedLabels.get(a.questionId)} · role not recorded` : byId.get(a.questionId)}</p>
      <p className={ui.sub}>{a.improvements[0] ?? "Review your answer and feedback."}</p>
      <details><summary>Review question</summary>{a.durationSeconds !== null && <p>Duration: {Math.floor(a.durationSeconds / 60)}:{String(a.durationSeconds % 60).padStart(2, "0")}</p>}<ScoreCard result={{ overall: a.overall, scores: a.scores, strengths: a.strengths, improvements: a.improvements, model: a.model }} /><details><summary>Transcript</summary><p style={{ whiteSpace: "pre-wrap" }}>{a.transcript}</p></details><Link href={`/app/interview?${new URLSearchParams({ ...base, q: a.questionId })}`}>Retry question</Link></details>
    </article>)}
  </section>;
}
