"use client";

import Link from "next/link";
import { useState } from "react";
import { norm } from "@/lib/types";
import { fitFamilies, fitRank, fitRating, isTargetFit, matchesFamily, ROLE_NEED_LABEL, SPONSOR_LABEL, type HiringFit } from "@/lib/companies/hiring-fit";
import { toggleTargetCompany } from "../sourcing-actions";
import { PendingButton, SourcingDialog } from "../sourcing-controls";
import ui from "../ui.module.css";
import s from "../sourcing.module.css";

export type CompanyListItem = {
  id: string;
  name: string;
  matching: number;
  connected: boolean;
  research: string;
  connections: number;
  fit: HiringFit | null;
};

function FitLine({ fit }: { fit: HiringFit }) {
  const rating = fitRating(fit)!;
  const marks = <><span className={s.fitRating} title={rating.title} aria-label={`Fit rating ${rating.label}: ${rating.title}`}>{rating.label}</span> {fit.roleFamily}: {ROLE_NEED_LABEL[fit.roleNeed]} · {SPONSOR_LABEL[fit.sponsorSignal]}
    {fit.routeIn ? <> · Way in: {fit.routeIn}</> : null}</>;
  if (!fit.note) return <small className={s.fitLine}>{marks}</small>;
  return <details className={s.fitLine}>
    <summary>{marks} · Note</summary>
    <p className={s.fitNote}>{fit.note} <span>(assessed {fit.assessedAt})</span></p>
  </details>;
}

export function CompanyList({ companies }: { companies: CompanyListItem[] }) {
  const [query, setQuery] = useState("");
  const [needsSetup, setNeedsSetup] = useState(false);
  const [family, setFamily] = useState<string | null>(null);
  const families = fitFamilies(companies.filter((c) => isTargetFit(c.fit)).map((c) => c.fit));
  const inFamily = (c: CompanyListItem) => !family || (isTargetFit(c.fit) && matchesFamily(c.fit, family));
  const visible = companies.filter((c) => (!needsSetup || !c.connected) && inFamily(c) && norm(c.name).includes(norm(query)));
  visible.sort((a, b) => fitRank(b.fit) - fitRank(a.fit) || a.name.localeCompare(b.name));
  const show = (next: { setup?: boolean; family?: string | null }) => { setNeedsSetup(next.setup ?? false); setFamily(next.family ?? null); };
  return (
    <section className={ui.panel} aria-label="All target companies">
      <div className={s.companySearch}>
        <div role="group" aria-label="Company filters" className={s.formFoot + " " + s.companyFilters}>
          <button className={ui.btn} type="button" aria-pressed={!needsSetup && !family} onClick={() => show({})}>All {companies.length}</button>
          {families.map((f) => <button key={f.family} className={ui.btn} type="button" aria-pressed={family === f.family}
            title={`Companies that may hire for ${f.family} and may sponsor, best fit first`}
            onClick={() => show({ family: f.family })}>{f.family} fit {f.count}</button>)}
          <button className={ui.btn} type="button" aria-pressed={needsSetup} onClick={() => show({ setup: true })}>Needs source setup {companies.filter((c) => !c.connected).length}</button>
        </div>
        {companies.length > 0 && <input className={ui.input} type="search" aria-label="Search companies" value={query}
          onChange={(e) => setQuery(e.target.value)} placeholder="Search companies" />}
      </div>
      {companies.length === 0 && <p className={ui.sub}>Add a target to start sourcing roles from its public board.</p>}
      {companies.length > 0 && visible.length === 0 && <div className={s.inlineHead}>
        <p className={ui.sub}>{query ? "No companies match your search." : family ? `No ${family} fits match.` : "No companies need source setup."}</p>
        {query && <button type="button" className={ui.btn} onClick={() => setQuery("")}>Clear search</button>}
      </div>}
      {visible.length > 0 && <div className={s.companyRow + " " + s.companyColumns} aria-hidden="true">
        <span>Company</span><span>Job source</span><span>Roles</span><span>Research</span><span>People</span>
      </div>}
      <ul className={s.companyList}>
        {visible.map((company) => {
          const path = "/app/companies/" + company.id;
          return (
            <li key={company.id} className={s.companyRow}>
              <span className={s.fitName}><strong><Link href={path}>{company.name}</Link></strong>{company.fit && <FitLine fit={company.fit} />}</span>
              <span>{company.connected ? "Connected" : "Setup needed"}</span>
              <Link href={path + "#company-roles"}>{company.matching} {company.matching === 1 ? "role" : "roles"}</Link>
              <Link href={path + "?view=research"} aria-label={`${company.research} — research for ${company.name}`}>{company.research}</Link>
              <Link href={path + "?view=network"}>{company.connections} {company.connections === 1 ? "person" : "people"}</Link>
              <SourcingDialog trigger="Remove" triggerLabel={"Remove " + company.name} title={"Remove " + company.name + "?"}>
                <form action={toggleTargetCompany.bind(null, company.id, false)} className={s.form}>
                  <p>New roles from this company will no longer appear in Today. Saved roles, research and people are unchanged.</p>
                  <div><PendingButton label="Remove target" /></div>
                </form>
              </SourcingDialog>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
