/**
 * The record a write named, for the activity log: a reference or a name, never content.
 * Only these argument keys are read, so CV text, letters and notes are not copied. The
 * record's own id or reference comes first (tools resolve by id before externalRef), then
 * what it hangs off, then a name: a role is shown with its company.
 */
const REF_KEYS = ["id", "applicationId", "contactId", "questionId", "roleId", "externalRef", "bulletId", "projectId", "companyId"] as const;
const MAX = 160;

export function activityTarget(args: unknown): string | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const a = args as Record<string, unknown>;
  const text = (key: string) => (typeof a[key] === "string" && a[key].trim() ? a[key].trim() : null);
  for (const key of REF_KEYS) {
    const v = text(key);
    if (v) return v.slice(0, MAX);
  }
  const named = text("name") ?? [text("role"), text("company")].filter(Boolean).join(", ");
  if (named) return named.slice(0, MAX);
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
