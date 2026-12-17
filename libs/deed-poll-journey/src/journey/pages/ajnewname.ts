/**
 * `/ajnewname` — the name the applicant is changing TO
 * (`.business_context/MoJ_forms/journey-map.md` §4.4).
 *
 * The three adult branches converge here, so this page has no branching of its own.
 *
 * No `autocomplete` on these fields, unlike `/ajoldname`. A browser filling a name field offers the
 * name it has stored, which is the applicant's CURRENT name — the one thing the new name must not
 * be. GOV.UK's names pattern assumes the field asks for the name the person already has.
 */
import type { PageDefinition } from "../page-definition.js";

export const ajnewname: PageDefinition = {
  id: "ajnewname",
  path: "/ajnewname",
  section: 2,
  // The own-name branch arrives from /ajyourself and the other two from /legalrepresentative; the
  // visited trail resolves which, and this is only the fallback for a deep link.
  backLink: "/ajyourself",
  fields: [
    { name: "ajnewname_text_1", type: "text", required: true },
    { name: "ajnewname_text_2", type: "text", required: false },
    { name: "ajnewname_text_3", type: "text", required: true }
  ],
  next: () => "/ajoldname"
};
