/**
 * How the Watchlist page presents itself (DESIGN.md section 5, Watchlist): board names people
 * recognise. Pure, so the page stays thin and this stays tested.
 */
import type { AtsKind } from "./ats";

const ATS_NAME: Record<Exclude<AtsKind, "unknown">, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  smartrecruiters: "SmartRecruiters",
};

/** The board's name when we read it daily; null when it has to be checked by hand. */
export function atsLabel(ats: AtsKind): string | null {
  return ats === "unknown" ? null : ATS_NAME[ats];
}
