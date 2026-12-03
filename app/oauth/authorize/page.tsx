import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "../../_components/logo";
import { getWorkspace } from "@/lib/db";
import { getOAuthClient } from "@/lib/db/oauth";
import { parseAuthorize } from "@/lib/oauth/protocol";
import page from "../../signin/page.module.css";
import styles from "./authorize.module.css";
import { leaveDemoAction } from "./actions";
import { Consent } from "./consent";

export const metadata: Metadata = { title: "Connect an assistant - JobSearch", robots: { index: false } };

type Params = Record<string, string | string[] | undefined>;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className={page.page}>
      <Link href="/" className={page.brand}><Logo size={22} /><span className={page.wordmark}>JobSearch</span></Link>
      <div className={page.panel}>{children}</div>
    </main>
  );
}

const Problem = ({ text }: { text: string }) => (
  <Shell><div className={page.intro}><h1>Cannot connect</h1><p className={page.sub} role="alert">{text}</p></div></Shell>
);

/** Where a return address leads, in words the user can check. */
function destination(uri: string): string {
  const u = new URL(uri);
  return u.protocol === "https:" || u.protocol === "http:" ? u.host : `the ${u.protocol.slice(0, -1)} app on this device`;
}

/**
 * The consent screen of OAuth for MCP (lib/oauth/protocol.ts). An invalid request, or one whose
 * return address the client did not register, stops here and is never redirected.
 */
export default async function Authorize({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const req = parseAuthorize(params);
  if (!req.ok) return <Problem text={req.reason} />;

  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (typeof v === "string") query[k] = v;

  const w = await getWorkspace();
  if (!w) redirect(`/signin?next=${encodeURIComponent(`/oauth/authorize?${new URLSearchParams(query)}`)}`);
  if (w.mode !== "live") {
    return (
      <Shell>
        <div className={page.intro}><h1>Cannot connect the demo</h1><p className={page.sub}>An assistant connects to your own account, not the demo.</p></div>
        <form action={leaveDemoAction} className={styles.form}>
          {Object.entries(query).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <div className={styles.buttons}><button type="submit" className={styles.allow}>Leave the demo and sign in</button></div>
        </form>
      </Shell>
    );
  }

  const client = await getOAuthClient(req.clientId);
  if (!client || !client.redirectUris.includes(req.redirectUri)) {
    return <Problem text="This assistant is not registered with that return address. Start again from your assistant." />;
  }

  const request: Record<string, string> = {
    client_id: req.clientId, redirect_uri: req.redirectUri, code_challenge: req.codeChallenge,
    ...(req.state !== undefined ? { state: req.state } : {}),
    ...(req.scope !== undefined ? { scope: req.scope } : {}),
  };
  const canWrite = req.scope === undefined || req.scope.trim() === "" || req.scope.split(/\s+/).includes("write");
  return (
    <Shell>
      <div className={page.intro}>
        <h1>Connect {client.name}?</h1>
        <p className={page.sub}>
          It will reach your JobSearch workspace for 90 days. You will be sent back to <strong className={styles.host}>{destination(req.redirectUri)}</strong>.
        </p>
      </div>
      <Consent request={request} canWrite={canWrite} />
      <p className={page.note}>The name above is what the assistant calls itself; check the address. You can disconnect it any time in Settings, under Assistant.</p>
    </Shell>
  );
}
