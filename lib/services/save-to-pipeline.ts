import type { LlmProvider } from "../adapters/llm";
import type { DbClient } from "../repos/db";
import { getApplication, getJdRaw, setSyncFields } from "../repos/applications";
import { MAX_POSTING_CHARS, PostingTooLongError, readRole } from "./read-role";

interface ReadPostingDeps {
  db: DbClient;
  llm: LlmProvider;
  buildCv: (applicationId: string) => Promise<void>;
}

/** The application's external_ref for a sourced role, so it is found again. */
export const sourcedRef = (jobId: string) => `sourced:${jobId}`;

/** The sourced role id behind an application's external_ref, or null for any other ref. */
export const sourcedJobIdOf = (ref: string | null): string | null => (ref?.startsWith("sourced:") ? ref.slice("sourced:".length) : null);

/**
 * Read an application's posting from the page: the pasted text (stored first, so a failed read
 * keeps it), or the text already kept when none is pasted. Builds the CV once read. Never
 * throws for a model failure: the page shows the error.
 */
export async function readPostingInto(
  deps: ReadPostingDeps,
  userId: string,
  applicationId: string,
  pasted: string,
): Promise<{ read: true; cvError?: string } | { read: false; error: string }> {
  const { db } = deps;
  const application = await getApplication(db, userId, applicationId);
  if (application?.hasSourcingKit) return { read: false, error: "Safe kits do not store raw posting text." };
  const text = pasted.trim();
  if (text.length > MAX_POSTING_CHARS) return { read: false, error: new PostingTooLongError(text.length).message };
  if (text) await setSyncFields(db, userId, applicationId, { jdRaw: text });
  else if (!(await getJdRaw(db, userId, applicationId))?.trim()) return { read: false, error: "Paste the posting's text first." };
  try {
    if (!(await readRole({ db, llm: deps.llm }, userId, applicationId))) return { read: false, error: "Paste the posting's text first." };
  } catch (err) {
    if (err instanceof PostingTooLongError) return { read: false, error: err.message };
    console.error("readPostingInto: reading the posting failed", err);
    return { read: false, error: "The posting couldn't be read just now. It's saved: try again in a moment." };
  }
  try {
    await deps.buildCv(applicationId);
    return { read: true };
  } catch (err) {
    return { read: true, cvError: err instanceof Error ? err.message.replace(/^tailorCv:\s*/, "") : "The CV could not be built." };
  }
}
