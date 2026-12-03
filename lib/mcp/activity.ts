/**
 * The record a write named, for the activity log: a reference or a name, never content.
 * Only these argument keys are read, so CV text, letters and notes are not copied.
 */
const TARGET_KEYS = ["externalRef", "company", "name", "id", "applicationId", "bulletId", "projectId", "questionId", "contactId", "roleId"] as const;

export function activityTarget(args: unknown): string | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const a = args as Record<string, unknown>;
  for (const key of TARGET_KEYS) {
    const v = a[key];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 160);
  }
  return null;
}

/** "save_cover_letter" -> "Save cover letter", for the Settings list. */
export function activityLabel(tool: string): string {
  const words = tool.replace(/_/g, " ").trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : tool;
}
