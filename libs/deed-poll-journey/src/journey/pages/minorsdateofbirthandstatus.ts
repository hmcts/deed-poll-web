/**
 * `/minorsdateofbirthandstatus` — the minor's date of birth (`.business_context/MoJ_forms/journey-map.md` §5.1).
 *
 * The captured page asks three overlapping questions: an age in years, the date of birth and "Is the minor aged 16
 * or 17?". Only the date is asked here (plan `docs/plans/20261214-citizen-minor-journey.md`, decision 2): the age is
 * derived from it, so the 16-or-17 answer that decides whether the minor's own consent letter is owed is no longer
 * self-declared. The slug keeps the captured "andstatus" because it is the spec's.
 */
import { isSixteenOrSeventeen, londonToday } from "../minor-journey.js";
import type { PageDefinition } from "../page-definition.js";

export const minorsdateofbirthandstatus: PageDefinition = {
  id: "minorsdateofbirthandstatus",
  path: "/minorsdateofbirthandstatus",
  section: 3,
  backLink: "/minorsmaritalstatus",
  fields: [{ name: "minorsdateofbirthandstatus_date_1", type: "date", required: true, mustBePast: true, youngerThanYears: 18 }],
  next: (answers) => (isSixteenOrSeventeen(answers, londonToday()) ? "/minorsconsentletter" : "/ajnationality")
};
