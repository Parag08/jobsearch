import { z } from "zod";
import { publicCompanyName } from "../companies/public-company";
import {
  fitRank, HiringFitSchema, hiringFitColumns, isTargetFit, matchesFamily, readHiringFit, type HiringFit, type HiringFitColumns,
} from "../companies/hiring-fit";
import { manyByPage, one, type DbClient } from "../repos/db";
import { addSourcingCompany, listSourcingCompanies, setCompanyWebsite } from "../repos/sourcing";
import { norm } from "../types";
import { companyWebsite } from "../watchlist/daily";

export const TargetCompanyInputSchema = HiringFitSchema.omit({ assessedAt: true }).extend({
  name: z.string().min(1).max(160),
  website: z.string().max(300).nullable().optional(),
});
export type TargetCompanyInput = z.input<typeof TargetCompanyInputSchema>;

export type TargetCompany = {
  id: string; name: string; website: string | null; active: boolean; fit: HiringFit | null; rank: number;
};

const FIT_COLUMNS = "role_family,role_need,sponsor_signal,route_in,fit_note,fit_assessed_at";

function toTarget(row: { id: string; name: string; website: string | null; active: boolean } & Partial<HiringFitColumns>): TargetCompany {
  const fit = readHiringFit({
    role_family: row.role_family ?? null, role_need: row.role_need ?? null, sponsor_signal: row.sponsor_signal ?? null,
    route_in: row.route_in ?? null, fit_note: row.fit_note ?? null, fit_assessed_at: row.fit_assessed_at ?? null,
  });
  return { id: row.id, name: row.name, website: row.website, active: row.active, fit, rank: fitRank(fit) };
}

/**
 * Add a company to the user's targets (or find it) and record its hiring fit.
 * Matched on the normalised name or the website, like adding a target by hand; a removed target comes back.
 */
export async function upsertTargetCompany(db: DbClient, userId: string, raw: TargetCompanyInput, date: string) {
  const input = TargetCompanyInputSchema.parse(raw);
  const { name: _name, website: _website, ...marks } = input;
  const parsed = HiringFitSchema.parse({ ...marks, assessedAt: date });
  const fit = { ...parsed, routeIn: parsed.routeIn || null, note: parsed.note || null };
  const name = publicCompanyName(input.name);
  if (!name) throw new Error("Enter an organization name (no personal details).");
  const website = input.website?.trim() ? companyWebsite(input.website.trim()) : null;
  if (input.website?.trim() && !website) throw new Error("Enter a public HTTPS company website.");

  const companies = await listSourcingCompanies(db, userId);
  const existing = companies.find((c) => c.identity === norm(name)) ?? (website ? companies.find((c) => c.website === website) : undefined);
  let id: string;
  if (existing?.active) {
    id = existing.id;
    if (website && !existing.website) await setCompanyWebsite(db, userId, existing.id, website);
  } else {
    const added = await addSourcingCompany(db, userId, existing?.name ?? name, website ?? "", date);
    if ("error" in added) throw new Error(added.error);
    id = added.company.id;
  }
  const row = await one(db.from("sourcing_companies").update(hiringFitColumns(fit)).eq("user_id", userId).eq("id", id)
    .select().single(), "sourcing_companies", "set hiring fit");
  return { created: !existing, company: toTarget(row) };
}

export async function listTargetCompanies(
  db: DbClient, userId: string, filter: { roleFamily?: string; targetsOnly?: boolean } = {},
): Promise<TargetCompany[]> {
  const rows = await manyByPage(db.from("sourcing_companies").select("id,name,website,active," + FIT_COLUMNS)
    .eq("user_id", userId).eq("active", true).order("id"), "sourcing_companies", "list targets");
  return rows.map(toTarget)
    .filter((c) => !filter.roleFamily || matchesFamily(c.fit, filter.roleFamily))
    .filter((c) => !filter.targetsOnly || isTargetFit(c.fit))
    .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
}
