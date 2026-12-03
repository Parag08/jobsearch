import { z } from "zod";
import { norm } from "../types";

/**
 * Start the experience bank from a pasted CV (ONBOARDING.md §3.2, ROADMAP U2). One small-tier
 * call splits the text into roles and their points; code then keeps only what is in the CV
 * word for word, so the model can sort the user's words but never add to them (rule 3).
 * The user confirms the result before anything is stored.
 */
export const CV_INTAKE = { maxChars: 12_000, minChars: 80, maxRoles: 12, maxPoints: 8, maxPointChars: 400, maxOutputTokens: 3_000 } as const;

export interface IntakeRole {
  org: string;
  title: string;
  dates: string | null;
  points: string[];
}

export interface IntakeResult {
  roles: IntakeRole[];
  /** Roles, dates and points the reply held that the CV does not: left out, and counted for the user. */
  dropped: number;
}

export function buildCvIntakePrompt(cvText: string): string {
  return [
    "Split this CV into the jobs it lists. Return JSON only:",
    '{"roles":[{"org":string,"title":string,"dates":string|null,"points":string[]}]}',
    "Rules:",
    "- Work experience only, newest first. Skip education, skills and interests.",
    "- Copy org, title, dates and every point word for word from the CV. Do not rewrite, merge, translate or add anything.",
    "- A point is one bullet or sentence about what the person did in that job.",
    "CV:",
    cvText,
  ].join("\n");
}

const flat = (s: string) => norm(s).replace(/\s+/g, " ").trim();
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

const ReplyRole = z.object({
  org: z.string(),
  title: z.string(),
  dates: z.string().nullable().optional(),
  points: z.array(z.string()).optional(),
});
const Reply = z.object({ roles: z.array(z.unknown()) });

/** The model's reply, checked against the CV it was given. Anything unreadable gives no roles. */
export function parseCvIntake(raw: string, cvText: string): IntakeResult {
  const json = /\{[\s\S]*\}/.exec(raw)?.[0];
  let parsed: z.infer<typeof Reply>;
  try {
    parsed = Reply.parse(JSON.parse(json ?? ""));
  } catch {
    return { roles: [], dropped: 0 };
  }
  const source = flat(cvText);
  const inCv = (s: string) => source.includes(flat(s));
  let dropped = 0;
  const roles: IntakeRole[] = [];
  for (const item of parsed.roles) {
    if (roles.length >= CV_INTAKE.maxRoles) break;
    const r = ReplyRole.safeParse(item);
    if (!r.success) continue;
    const org = tidy(r.data.org);
    const title = tidy(r.data.title);
    if (!org || !title || !inCv(org) || !inCv(title)) {
      dropped += 1;
      continue;
    }
    let dates = r.data.dates ? tidy(r.data.dates) : null;
    if (dates && !inCv(dates)) {
      dates = null;
      dropped += 1;
    }
    const points: string[] = [];
    for (const p of r.data.points ?? []) {
      const text = tidy(p);
      if (!text) continue;
      if (text.length > CV_INTAKE.maxPointChars || !inCv(text)) dropped += 1;
      else if (points.length < CV_INTAKE.maxPoints && !points.includes(text)) points.push(text);
    }
    roles.push({ org, title, dates, points });
  }
  return { roles, dropped };
}

const Confirmed = z
  .array(
    z.object({
      org: z.string().trim().min(1).max(120),
      title: z.string().trim().min(1).max(120),
      dates: z.string().trim().max(60).nullable(),
      points: z.array(z.string().trim().min(1).max(CV_INTAKE.maxPointChars)).max(CV_INTAKE.maxPoints),
    }),
  )
  .min(1)
  .max(CV_INTAKE.maxRoles);

/** The roles the user ticked, as the page sends them back. Null when the payload is not that. */
export function parseConfirmedRoles(payload: string): IntakeRole[] | null {
  try {
    const r = Confirmed.safeParse(JSON.parse(payload));
    return r.success ? r.data.map((x) => ({ ...x, dates: x.dates || null })) : null;
  } catch {
    return null;
  }
}

/** Roles not yet in the bank, matched on org and title, so a second import adds only what is new. */
export function newRoles(roles: IntakeRole[], existing: { org: string; role: string | null }[]): IntakeRole[] {
  const have = new Set(existing.map((e) => `${flat(e.org)}|${flat(e.role ?? "")}`));
  return roles.filter((r) => !have.has(`${flat(r.org)}|${flat(r.title)}`));
}

/** A role typed by hand: where, as what, and when. */
export function roleFromForm(f: FormData): { ok: true; value: IntakeRole } | { ok: false; error: string } {
  const get = (k: string) => tidy(String(f.get(k) ?? ""));
  const org = get("org");
  const title = get("title");
  const dates = get("dates");
  if (!org) return { ok: false, error: "Add where you worked." };
  if (!title) return { ok: false, error: "Add your title there." };
  if (org.length > 120 || title.length > 120 || dates.length > 60) return { ok: false, error: "Keep each field short." };
  return { ok: true, value: { org, title, dates: dates || null, points: [] } };
}
