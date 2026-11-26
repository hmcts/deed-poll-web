/**
 * `/dateofbirth` — the applicant's date of birth.
 *
 * Not a captured page. The adult journey never asks the applicant's date of birth, yet every limb of
 * the section derivation turns on it: 1 January 1983 for birth in the UK, 21 May 2002 for a
 * territory or Commonwealth country, and on or before 31 December 1982 for section 11(1).
 *
 * This is the first page in the service that asks for a date, so it is the page the date branch of
 * `journey-fields.njk` and the `date` schema in `page-validation.ts` are exercised against.
 */
import type { Answers } from "../answer-store.js";
import { isSectionElevenCandidate, isSectionOneCandidate } from "../citizenship-derivation.js";
import { categoriseCountry } from "../countries.js";
import type { PageDefinition } from "../page-definition.js";

export const dateofbirth: PageDefinition = {
  id: "dateofbirth",
  path: "/dateofbirth",
  backLink: "/placeofbirth",
  fields: [{ name: "dateofbirth_date_1", type: "date", required: true, mustBePast: true }],
  next: nextFrom
};

/**
 * Ask only the question that can change the outcome.
 *
 * The parental-status and British-citizen questions each decide a single limb, so asking both of
 * everybody would put an unanswerable question in front of most applicants (MIN-8). An applicant
 * born outside every recognised category reaches an explicit eligibility outcome rather than being
 * carried on to a derivation that cannot produce anything (MIN-9).
 */
function nextFrom(answers: Answers): string {
  if (isSectionOneCandidate(answers)) return "/parentstatusatbirth";
  if (isSectionElevenCandidate(answers)) return "/britishcitizen";
  if (categoriseCountry(stringAnswer(answers, "placeofbirth_select_1")) === "elsewhere") return "/cannot-use-this-service";

  return "/citizenshipsection";
}

function stringAnswer(answers: Answers, field: string): string | undefined {
  const value = answers[field];
  return typeof value === "string" ? value : undefined;
}
