import { BANNED, NUMBER } from "../cover-letter";
import type { MessageContext } from "../outreach";

/**
 * The first message to a contact (ROADMAP N2). The prompt carries the compact context from
 * `buildMessageContext` and the one thing the user wants to ask - never CV points or
 * history - and the draft is checked by rules before it is shown. Nothing is sent or saved.
 */
export const FIRST_MESSAGE = { maxWords: 90, askMax: 300, projects: 2, maxOutputTokens: 300 } as const;

export function buildFirstMessagePrompt(ctx: MessageContext, opts: { ask: string; sender: string }): string {
  const c = ctx.contact;
  const who = [c.role, c.company].filter(Boolean).join(" at ");
  const lines = [
    "Write a short first message to a professional contact, as plain text ready to paste.",
    `To: ${c.name}${who ? ` (${who})` : ""}`,
    opts.sender ? `From: ${opts.sender}` : "",
    ctx.sharedGround.length ? `Shared ground: ${ctx.sharedGround.join("; ")}` : "",
    ctx.relevantProjects.length ? `Sender's related work (names only): ${ctx.relevantProjects.slice(0, FIRST_MESSAGE.projects).map((p) => p.name).join("; ")}` : "",
    `The one ask: ${opts.ask}`,
    "Rules:",
    `- Under ${FIRST_MESSAGE.maxWords} words. Greeting, one or two sentences of context, the ask, a thank-you.`,
    `- ${ctx.oneAskRule}`,
    "- Use only the facts above. No numbers, achievements or claims that are not given here.",
    "- Plain and specific. No flattery, no hype words, no subject line, no placeholders.",
  ];
  return lines.filter(Boolean).join("\n");
}

/** The facts the prompt gives the model: the only place a number in the draft may come from. */
export function messageFacts(ctx: MessageContext, ask: string): string {
  const c = ctx.contact;
  return [ask, c.name, c.role, c.company, ...ctx.sharedGround, ...ctx.relevantProjects.slice(0, FIRST_MESSAGE.projects).map((p) => p.name)].filter(Boolean).join(" ");
}

/** The model's reply as a message: no wrapping quotes, no subject line. */
export function cleanMessage(raw: string): string {
  return raw.trim().replace(/^subject:.*\n+/i, "").replace(/^["“]([\s\S]*)["”]$/, "$1").trim();
}

export interface MessageIssue {
  kind: "banned-word" | "number" | "length";
  detail: string;
}

/** Rules-only checks: hype words, a figure the user did not supply, and length. */
export function checkFirstMessage(text: string, allowedText: string): MessageIssue[] {
  const issues: MessageIssue[] = [];
  const banned = [...new Set((text.match(BANNED) ?? []).map((w) => w.toLowerCase()))];
  if (banned.length) issues.push({ kind: "banned-word", detail: banned.join(", ") });
  const allowed = new Set(allowedText.match(NUMBER) ?? []);
  const numbers = [...new Set(text.match(NUMBER) ?? [])].filter((n) => !allowed.has(n));
  if (numbers.length) issues.push({ kind: "number", detail: numbers.join(", ") });
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words > FIRST_MESSAGE.maxWords) issues.push({ kind: "length", detail: `${words} words, aim for under ${FIRST_MESSAGE.maxWords}` });
  return issues;
}
