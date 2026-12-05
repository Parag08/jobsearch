import { z } from "zod";
import { norm } from "../types";

/**
 * How well a target company fits a line of work, on three marks the user (or their agent) sets:
 * does it hire for the role family, will it sponsor a work pass, and is there a way in.
 * The family is data (e.g. "FDE"), never a constant: every user picks their own.
 */
export const RoleNeedSchema = z.enum(["posted", "likely", "none"]);
export const SponsorSignalSchema = z.enum(["strong", "likely", "unlikely"]);

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).nullable().optional();

export const HiringFitSchema = z.strictObject({
  roleFamily: text(40).min(1),
  roleNeed: RoleNeedSchema,
  sponsorSignal: SponsorSignalSchema,
  routeIn: optionalText(200),
  note: optionalText(600),
  assessedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type HiringFit = z.infer<typeof HiringFitSchema>;

export const ROLE_NEED_LABEL: Record<HiringFit["roleNeed"], string> = {
  posted: "Role posted", likely: "Likely to hire", none: "No need seen",
};
export const SPONSOR_LABEL: Record<HiringFit["sponsorSignal"], string> = {
  strong: "Sponsors", likely: "Likely sponsors", unlikely: "Unlikely",
};

const NEED_POINTS = { posted: 2, likely: 1, none: 0 } as const;
const SPONSOR_POINTS = { strong: 2, likely: 1, unlikely: 0 } as const;

/** 0-5: role need + sponsorship + one for a way in. -1 when the company has not been assessed. */
export function fitRank(fit: HiringFit | null): number {
  if (!fit) return -1;
  return NEED_POINTS[fit.roleNeed] + SPONSOR_POINTS[fit.sponsorSignal] + (fit.routeIn?.trim() ? 1 : 0);
}

/** The rank shown as a rating out of 5, with a tooltip saying how it was reached. */
export function fitRating(fit: HiringFit | null): { score: number; label: string; title: string } | null {
  if (!fit) return null;
  const way = fit.routeIn?.trim() ? "way in (1)" : "no way in yet (0)";
  const score = fitRank(fit);
  return {
    score, label: `${score}/5`,
    title: `${ROLE_NEED_LABEL[fit.roleNeed]} (${NEED_POINTS[fit.roleNeed]}) + ${SPONSOR_LABEL[fit.sponsorSignal]} (${SPONSOR_POINTS[fit.sponsorSignal]}) + ${way}`,
  };
}

/** Worth pursuing for the family: some sign of the role, and not a company that will not sponsor. */
export function isTargetFit(fit: HiringFit | null): boolean {
  return !!fit && fit.roleNeed !== "none" && fit.sponsorSignal !== "unlikely";
}

export function matchesFamily(fit: HiringFit | null, family: string): boolean {
  return !!fit && norm(fit.roleFamily) === norm(family);
}

export function fitFamilies(fits: (HiringFit | null)[]): { family: string; count: number }[] {
  const byKey = new Map<string, { family: string; count: number }>();
  for (const fit of fits) {
    if (!fit) continue;
    const key = norm(fit.roleFamily);
    const entry = byKey.get(key) ?? { family: fit.roleFamily, count: 0 };
    entry.count += 1;
    byKey.set(key, entry);
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.family.localeCompare(b.family));
}

export type HiringFitColumns = {
  role_family: string | null; role_need: string | null; sponsor_signal: string | null;
  route_in: string | null; fit_note: string | null; fit_assessed_at: string | null;
};

export function readHiringFit(row: HiringFitColumns): HiringFit | null {
  const parsed = HiringFitSchema.safeParse({
    roleFamily: row.role_family ?? "", roleNeed: row.role_need, sponsorSignal: row.sponsor_signal,
    routeIn: row.route_in, note: row.fit_note, assessedAt: row.fit_assessed_at ?? "",
  });
  return parsed.success ? { ...parsed.data, routeIn: parsed.data.routeIn || null, note: parsed.data.note || null } : null;
}

export function hiringFitColumns(fit: HiringFit): HiringFitColumns {
  return {
    role_family: fit.roleFamily, role_need: fit.roleNeed, sponsor_signal: fit.sponsorSignal,
    route_in: fit.routeIn || null, fit_note: fit.note || null, fit_assessed_at: fit.assessedAt,
  };
}
