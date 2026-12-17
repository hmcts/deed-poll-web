/**
 * `/naturalisation` — does the applicant hold a certificate of naturalisation or registration?
 *
 * Not a captured page. The first of the factual questions that replace the `/ajnationalityact`
 * section picker (NAT-1), ported from the NestJS prototype's `src/journey/citizenship-questions.pages.ts`.
 *
 * Asked first because "yes" settles the section on its own, so an applicant who holds a certificate
 * is never asked where or when they were born.
 */
import { DONT_KNOW } from "../citizenship-derivation.js";
import type { PageDefinition } from "../page-definition.js";

export const naturalisation: PageDefinition = {
  id: "naturalisation",
  path: "/naturalisation",
  section: 4,
  backLink: "/ajnationality",
  fields: [
    {
      name: "naturalisation_radios_1",
      type: "radios",
      required: true,
      // "I don't know" on every conditional citizenship question (NAT-8). The prototype offered
      // "I'm not sure" here and "I don't know" on the other two; one wording, because an applicant
      // meeting the same escape hatch three times should not have to decide whether the difference
      // is meaningful.
      options: [{ value: "Yes" }, { value: "No" }, { value: DONT_KNOW }]
    }
  ],
  next: (answers) => (answers.naturalisation_radios_1 === "Yes" ? "/citizenshipsection" : "/placeofbirth")
};
