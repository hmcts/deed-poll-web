/**
 * `/ajnationality` — which citizenship category the applicant claims
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * The first page of the shared tail. The `aj` prefix is legacy: the minor journey reaches this page
 * too, which is spec defect D6 (every hint reads "Applicant" while the subject is the minor). The
 * fork is plan 02's, so nothing here assumes the adult.
 *
 * The captured page offers no "none of these", so an ineligible applicant cannot get past it — spec
 * defect D5, left as the spec has it and fixed in plan 03 alongside the rest of D1–D10. The derived
 * flow this page now leads into does give an out: an applicant born outside every recognised
 * category reaches `/cannot-use-this-service` rather than a dead end.
 */
import type { PageDefinition } from "../page-definition.js";

export const ajnationality: PageDefinition = {
  id: "ajnationality",
  path: "/ajnationality",
  backLink: "/ajcurrentstatus",
  fields: [
    {
      name: "ajnationality_radios_1",
      type: "radios",
      required: true,
      options: [
        { value: "British citizen" },
        { value: "British dependent territories citizen" },
        { value: "Commonwealth citizen" }
      ]
    }
  ],
  // The captured next page is `/ajnationalityact`, which asks the applicant to pick a section of the
  // British Nationality Act 1981 unaided. NAT-1 forbids that, so the section is derived from the
  // factual questions that start here — see `../citizenship-derivation.ts`.
  next: () => "/naturalisation"
};
