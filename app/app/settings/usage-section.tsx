import type { Workspace } from "@/lib/db";
import { listTokenLedgerForUsage, USAGE_ROW_LIMIT } from "@/lib/repos/token-ledger";
import { SECTIONS } from "@/lib/settings/sections";
import { usageSummary, type UsageLine } from "@/lib/usage/summary";
import styles from "./settings.module.css";

const n = new Intl.NumberFormat("en");

function Lines({ id, title, first, lines }: { id: string; title: string; first: string; lines: UsageLine[] }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={styles.activityHead}>{title}</h2>
      <table className={styles.usageTable}>
        <thead><tr><th scope="col">{first}</th><th scope="col">Calls</th><th scope="col">Tokens</th></tr></thead>
        <tbody>
          {lines.map((l) => <tr key={l.name}><td>{l.name}</td><td>{n.format(l.calls)}</td><td>{n.format(l.tokens)}</td></tr>)}
        </tbody>
      </table>
    </section>
  );
}

export async function UsageSection(w: Workspace) {
  const today = new Date().toISOString().slice(0, 10);
  const ledger = await listTokenLedgerForUsage(w.db, w.userId);
  const s = usageSummary(ledger, today);
  return (
    <>
      <h1 className={styles.title}>{SECTIONS.usage}</h1>
      <p className={styles.help}>What the app's own AI calls used in the last {s.days} days. Some counts are estimates; this is not a bill. Your assistant's own usage is not included.</p>
      {ledger.length >= USAGE_ROW_LIMIT && <p className={styles.help} role="status">Only the newest {n.format(USAGE_ROW_LIMIT)} calls are counted.</p>}
      {s.total.calls === 0 ? <p className={styles.help}>No AI calls yet.</p> : <>
        <dl className={styles.usageTotals}>
          <div><dt>Calls</dt><dd>{n.format(s.total.calls)}</dd></div>
          <div><dt>Tokens in</dt><dd>{n.format(s.total.tokensIn)}</dd></div>
          <div><dt>Tokens out</dt><dd>{n.format(s.total.tokensOut)}</dd></div>
          <div><dt>Today</dt><dd>{n.format(s.today)}</dd></div>
        </dl>
        <Lines id="usage-by-job" title="By job" first="Job" lines={s.byModule} />
        <Lines id="usage-by-model" title="By model" first="Model" lines={s.byModel} />
      </>}
    </>
  );
}
