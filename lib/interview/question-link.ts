/** Job-based plans can include general bank topics that are not in the role's question list. */
export function questionPracticeHref(base: Record<string, string>, id: string): string {
  const context = id.startsWith("role:") || id.startsWith("company:") ? base : { prep: "general", tab: "behavioural" };
  return `/app/interview?${new URLSearchParams({ ...context, q: id })}`;
}
