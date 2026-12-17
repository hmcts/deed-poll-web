/**
 * `/ajcurrentstatus` — the applicant's legal marital status
 * (`.business_context/MoJ_forms/journey-map.md` §4.4).
 *
 * The answer does not branch the journey, but it decides which supporting documents the applicant
 * must upload (a marriage certificate, a decree absolute), so the option VALUES are the captured
 * strings and are read again by the supporting-documents pages in plan 01 task 5.
 */
import type { PageDefinition } from "../page-definition.js";

export const ajcurrentstatus: PageDefinition = {
  id: "ajcurrentstatus",
  path: "/ajcurrentstatus",
  section: 3,
  backLink: "/applicantsaddress",
  fields: [
    {
      name: "ajcurrentstatus_radios_1",
      type: "radios",
      required: true,
      options: [
        { value: "Single, never married and never registered in a civil partnership" },
        { value: "Married/civil partnership" },
        { value: "Widowed" },
        { value: "Divorced/civil partnership dissolved" }
      ]
    }
  ],
  next: () => "/ajnationality"
};
