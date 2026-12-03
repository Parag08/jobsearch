import Link from "next/link";
import { headers } from "next/headers";
import type { Workspace } from "@/lib/db";
import { listApiTokens } from "@/lib/repos/api-tokens";
import { listAgentActivity } from "@/lib/repos/agent-activity";
import { activityLabel } from "@/lib/mcp/activity";
import { TOOLS } from "@/lib/mcp/tools";
import { settingsHref } from "@/lib/settings/sections";
import { AssistantAccess, SetupInstructions } from "./assistant-access";
import styles from "./settings.module.css";
import ui from "../ui.module.css";

export async function AssistantSection(w: Workspace) {
  const [h, tokens, activity] = await Promise.all([
    headers(),
    w.mode === "live" ? listApiTokens(w.db, w.userId) : [],
    // The table arrives with migration 0028; until it is applied the list is simply empty.
    w.mode === "live" ? listAgentActivity(w.db, w.userId).catch(() => []) : [],
  ]);
  const when = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const protocol = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const endpoint = `${protocol}://${host}/api/mcp`;
  const signIn = `/signin?next=${encodeURIComponent(settingsHref("assistant"))}`;
  return (
    <>
      {w.mode === "live" ? <AssistantAccess tokens={tokens} endpoint={endpoint} now={new Date().toISOString()} /> :
        <section className={styles.assistantCard} id="assistant-access" tabIndex={-1}>
          <h2>Connect your own assistant</h2>
          <p>Assistant access is available in your own workspace, not in the demo.</p>
          <Link className={ui.btn} data-primary="" href={signIn}>Sign in</Link>
        </section>}
      {w.mode !== "live" && <details className={`${styles.panel} ${styles.assistantDetails}`}>
        <summary>Setup instructions</summary>
        <div className={styles.groupNote}>
          <section aria-label="Connection steps">
            <ol><li>Sign in to create a key, then copy it.</li><li>Set up your MCP client:</li></ol>
            <SetupInstructions endpoint={endpoint} />
          </section>
        </div>
      </details>}
      {w.mode === "live" && <section aria-labelledby="assistant-activity">
        <h2 id="assistant-activity" className={styles.activityHead}>Recent activity</h2>
        {activity.length ? <ul className={styles.activityList}>
          {activity.map((e, i) => <li key={i} data-failed={e.ok ? undefined : ""}>
            <span>{activityLabel(e.tool)}{e.target ? <> · <span className={styles.activityTarget}>{e.target}</span></> : null}</span>
            <span className={styles.activityWhen}>{e.ok ? "" : "Not saved · "}<time dateTime={e.at}>{when.format(new Date(e.at))} UTC</time></span>
          </li>)}
        </ul> : <p className={styles.help}>Changes your assistant makes will show here.</p>}
      </section>}
      {w.mode === "live" && <p className={styles.help}>Using Claude, ChatGPT or another assistant that connects by sign-in? Add <code>{endpoint}</code> as a connector there and sign in when asked. No key needed.</p>}
      <details className={`${styles.panel} ${styles.assistantDetails}`}>
        <summary>Technical details</summary>
        <div className={styles.groupNote}>
          <p>It connects over MCP at <code>{endpoint}</code>. Tools: {TOOLS.map((tool) => tool.name).join(", ")}.</p>
        </div>
      </details>
    </>
  );
}
