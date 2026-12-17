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
import { afterBirthDetails } from "../citizenship-derivation.js";
import type { PageDefinition } from "../page-definition.js";

export const dateofbirth: PageDefinition = {
  id: "dateofbirth",
  path: "/dateofbirth",
  section: 4,
  backLink: "/placeofbirth",
  fields: [{ name: "dateofbirth_date_1", type: "date", required: true, mustBePast: true }],
  next: afterBirthDetails
};
