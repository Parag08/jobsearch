/** The story capture form on Experience: what the user typed, checked, nothing added. */
export const STORY_FIELD_MAX = 2_000;

export interface StoryForm {
  projectId: string;
  bulletId: string | null;
  situation: string;
  task: string;
  action: string;
  result: string;
}

type Parsed = { ok: true; value: StoryForm } | { ok: false; error: string };

export function parseStoryForm(f: FormData): Parsed {
  const get = (k: string) => String(f.get(k) ?? "").trim();
  const value: StoryForm = {
    projectId: get("projectId"),
    bulletId: get("bulletId") || null,
    situation: get("situation"),
    task: get("task"),
    action: get("action"),
    result: get("result"),
  };
  if (!value.projectId) return { ok: false, error: "Pick the role this story belongs to." };
  if (!value.action) return { ok: false, error: "Add what you did." };
  if (!value.result) return { ok: false, error: "Add the result: what changed because of it?" };
  for (const part of [value.situation, value.task, value.action, value.result]) {
    if (part.length > STORY_FIELD_MAX) return { ok: false, error: `Keep each part under ${STORY_FIELD_MAX} characters.` };
  }
  return { ok: true, value };
}
