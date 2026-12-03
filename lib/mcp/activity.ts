/**
 * The record a write named, for the activity log: a reference or a name, never content.
 * Only these argument keys are read, so CV text, letters and notes are not copied. An id
 * comes first because the tools resolve by id before externalRef; a person's or role's own
 * name comes before the company it belongs to.
 */
const TARGET_KEYS = ["id", "applicationId", "contactId", "bulletId", "questionId", "roleId", "externalRef", "name", "role", "projectId", "companyId", "company"] as const;
const MAX = 160;

export function activityTarget(args: unknown): string | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const a = args as Record<string, unknown>;
  for (const key of TARGET_KEYS) {
    const v = a[key];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, MAX);
  }
  // Tools that act on several records at once (remove_interview_questions).
  const refs = a.externalRefs;
  if (Array.isArray(refs)) {
    const named = refs.filter((r): r is string => typeof r === "string" && !!r.trim()).map((r) => r.trim());
    if (named.length) return named.join(", ").slice(0, MAX);
  }
  return null;
}

/** "save_cover_letter" -> "Save cover letter", for the Settings list. */
export function activityLabel(tool: string): string {
  const words = tool.replace(/_/g, " ").trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : tool;
}
