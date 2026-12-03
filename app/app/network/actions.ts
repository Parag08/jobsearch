"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getWorkspace } from "@/lib/db";
import { addContact, editContact, logConversation } from "@/lib/services/network";
import type { ContactForm } from "@/lib/networking/contacts";
import { GATEWAY_PREMIUM_MODEL } from "@/lib/adapters/vercel-gateway";
import { buildFirstMessagePrompt, checkFirstMessage, cleanMessage, FIRST_MESSAGE, messageFacts, type MessageIssue } from "@/lib/networking/first-message";
import { buildMessageContext } from "@/lib/outreach";
import { listContactsWithInteractions } from "@/lib/repos/contacts";
import { getProfile } from "@/lib/repos/profiles";
import { listProjects } from "@/lib/repos/projects";
import { logTokens } from "@/lib/repos/token-ledger";
import { AiCallLimitError, aiReady, aiWrite } from "@/lib/services/ai-write";
import { envFor } from "@/lib/services/settings";
import { estimateTokens } from "@/lib/token-meter";

/** The Network tab's writes (ROADMAP N1) are rules only; the first-message draft (N2) is the one model call. */

async function ws() {
  const w = await getWorkspace();
  if (!w) redirect("/signin");
  return w;
}

const field = (f: FormData, k: string) => String(f.get(k) ?? "");

function refresh() {
  revalidatePath("/app/network");
  revalidatePath("/app");
  revalidatePath("/app/home");
  revalidatePath("/app/watchlist");
}

export interface AddContactState {
  error: string;
  /** What was typed, so the form shows it again: React clears a form after its action. */
  values: ContactForm;
}

/** Returns an error to show on the form, or redirects to the contact's row. */
export async function addContactAction(_prev: AddContactState | null, form: FormData): Promise<AddContactState | null> {
  const { db, userId } = await ws();
  const values: ContactForm = {
    name: field(form, "name"),
    linkedin: field(form, "linkedin"),
    company: field(form, "company"),
    role: field(form, "role"),
    warmth: field(form, "warmth"),
    how: field(form, "how"),
  };
  const r = await addContact(db, userId, values);
  if ("error" in r) return { error: r.error, values };
  refresh();
  redirect(`/app/network?${r.created ? "added" : "found"}=${encodeURIComponent(r.contact.id)}#contact-${encodeURIComponent(r.contact.id)}`);
}

export async function logConversationAction(contactId: string, form: FormData): Promise<void> {
  const { db, userId } = await ws();
  const followup = field(form, "followup");
  await logConversation(
    db,
    userId,
    contactId,
    { date: field(form, "date"), channel: field(form, "channel"), summary: field(form, "summary") },
    followup ? followup : undefined,
  );
  refresh();
  redirect(`/app/network?logged=${encodeURIComponent(contactId)}#contact-${encodeURIComponent(contactId)}`);
}

export async function editContactAction(contactId: string, form: FormData): Promise<void> {
  const { db, userId } = await ws();
  await editContact(db, userId, contactId, {
    warmth: field(form, "warmth"),
    status: field(form, "status"),
    nextFollowup: field(form, "followup") || null,
  });
  refresh();
  redirect(`/app/network#contact-${encodeURIComponent(contactId)}`);
}

export interface DraftMessageState {
  ask: string;
  draft?: string;
  issues?: MessageIssue[];
  error?: string;
}

/** Draft a first message for one contact from their details and the one ask typed. Nothing is sent or saved. */
export async function draftFirstMessageAction(contactId: string, _prev: DraftMessageState, form: FormData): Promise<DraftMessageState> {
  const w = await ws();
  const { db, userId } = w;
  const ask = field(form, "ask").trim().replace(/\s+/g, " ");
  if (!ask) return { ask, error: "Say what you want to ask." };
  if (ask.length > FIRST_MESSAGE.askMax) return { ask, error: `Keep the ask under ${FIRST_MESSAGE.askMax} characters.` };
  if (!aiReady(w)) return { ask, error: "No AI provider is set up, so drafts are off." };

  const [contacts, projects, profile, env] = await Promise.all([
    listContactsWithInteractions(db, userId),
    listProjects(db, userId),
    getProfile(db, userId),
    envFor(db, userId),
  ]);
  const contact = contacts.find((c) => c.id === contactId);
  if (!contact) return { ask, error: "That person is no longer in your network." };

  const model = env.AI_GATEWAY_PREMIUM_MODEL ?? GATEWAY_PREMIUM_MODEL;
  const ctx = buildMessageContext(contact, projects);
  const prompt = buildFirstMessagePrompt(ctx, { ask, sender: profile?.displayName ?? "" });
  try {
    const draft = cleanMessage(await aiWrite(w, "first-message", { model, prompt, json: false, maxOutputTokens: FIRST_MESSAGE.maxOutputTokens }));
    if (!draft) return { ask, error: "No draft came back. Try again." };
    if (!w.cannedAi) {
      await logTokens(db, userId, {
        date: new Date().toISOString().slice(0, 10), module: "first-message", model, tokensIn: estimateTokens(prompt), tokensOut: estimateTokens(draft),
      }).catch(() => undefined);
    }
    return { ask, draft, issues: checkFirstMessage(draft, messageFacts(ctx, ask)) };
  } catch (e) {
    if (e instanceof AiCallLimitError) return { ask, error: "You have reached the AI limit for now. Try again later." };
    return { ask, error: "Couldn't draft the message. Try again." };
  }
}
