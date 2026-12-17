/**
 * `/ajyourself` — which of the three adult branches the applicant is on
 * (`.business_context/MoJ_forms/journey-map.md` §4.4, edges E3–E5).
 *
 * This is the only page that decides the adult branch, and the branch decides 3–4 later pages, so
 * the three option values are named constants rather than repeated literals: a typo between the
 * option list and `next` would route a legal representative into the own-name journey, and nothing
 * downstream would notice.
 */
import type { PageDefinition } from "../page-definition.js";

const FIELD = "ajyourself_radios_1";

const OWN_NAME = "Yes, I am changing my own name";
const LEGAL_REPRESENTATIVE = "No, I am a legal representative changing a client's name";
const ON_BEHALF = "No, I am completing this form on behalf of someone else, who is unable to complete the form";

export const ajyourself: PageDefinition = {
  id: "ajyourself",
  path: "/ajyourself",
  section: 1,
  backLink: "/journeytype",
  fields: [
    {
      name: FIELD,
      type: "radios",
      required: true,
      options: [{ value: OWN_NAME }, { value: LEGAL_REPRESENTATIVE }, { value: ON_BEHALF }]
    }
  ],
  next: (answers) => {
    switch (answers[FIELD]) {
      case LEGAL_REPRESENTATIVE:
        return "/legalrepresentative";
      case ON_BEHALF:
        return "/consentlettertolodgeonbehalfofanadult";
      default:
        return "/ajnewname";
    }
  }
};
