import type { DbClient } from "../repos/db";
import { getProfile } from "../repos/profiles";
import { parseLetterBank, type LetterBank } from "./index";

/**
 * The bank a user without one of their own gets. It states no fact about anybody: the
 * personal sentences (career anchor, logistics) are empty, so the prompt asks for none
 * (CLAUDE.md rules 3 and 4).
 */
export const NEUTRAL_LETTER_BANK: LetterBank = parseLetterBank({
  signOff: "Yours sincerely,",
  spineAnchor: "",
  usefulOpener: "That is where I believe I can contribute to your team.",
  logistics: "",
  close: "Thank you for your time; I would be glad to discuss the role further.",
  implementationTriads: [
    "the plan that was approved but never resourced, the process that assumed more people than it had, the change that was announced rather than adopted",
    "the project with no clear owner, the measure picked because it was easy to count, the tool rolled out without asking the people who would use it",
  ],
});

/**
 * The letter bank for one user: their own (profiles.letter_bank, migration 0035) or the
 * neutral one. Read through the caller's workspace, so RLS (request path) or the token's
 * user_id filter (MCP path) keeps it to that user. Never a bundled personal file.
 */
export async function letterBankFor(w: { db: DbClient; userId: string }): Promise<LetterBank> {
  const profile = await getProfile(w.db, w.userId);
  return profile?.letterBank ?? NEUTRAL_LETTER_BANK;
}
