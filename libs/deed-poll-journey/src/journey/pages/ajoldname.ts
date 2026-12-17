/**
 * `/ajoldname` — the name the applicant is changing FROM
 * (`.business_context/MoJ_forms/journey-map.md` §4.4).
 *
 * Captured AFTER the new name in every branch, which is the order the spec records.
 *
 * These fields ask for the name the applicant already holds, so they carry the `autocomplete`
 * tokens from the GOV.UK names pattern — see the note in `ajnewname.ts` for why its fields do not.
 */
import type { PageDefinition } from "../page-definition.js";

export const ajoldname: PageDefinition = {
  id: "ajoldname",
  path: "/ajoldname",
  section: 2,
  backLink: "/ajnewname",
  fields: [
    { name: "ajoldname_text_1", type: "text", required: true, autocomplete: "given-name" },
    { name: "ajoldname_text_2", type: "text", required: false, autocomplete: "additional-name" },
    { name: "ajoldname_text_3", type: "text", required: true, autocomplete: "family-name" }
  ],
  next: () => "/applicantsaddress"
};
