/**
 * `/legalrepresentative` — "Your details", the person completing the form for someone else
 * (`.business_context/MoJ_forms/journey-map.md` §4.4).
 *
 * Shared by the legal-rep and on-behalf branches, with the same generic heading on both and no
 * relationship question, as captured. `backLink` is only the fallback for a deep link: the visited trail
 * gives `/consentlettertolodgeonbehalfofanadult` on the on-behalf branch.
 *
 * The address takes its parts and postcode rule from `ADDRESS_PARTS`, as `/applicantsaddress` does.
 */
import type { PageDefinition } from "../page-definition.js";

export const legalrepresentative: PageDefinition = {
  id: "legalrepresentative",
  path: "/legalrepresentative",
  section: 1,
  backLink: "/ajyourself",
  fields: [
    { name: "legalrepresentative_text_1", type: "text", required: true, autocomplete: "name" },
    { name: "legalrepresentative_email_1", type: "email", required: true, maxLength: 256, autocomplete: "email" },
    { name: "legalrepresentative_address_1", type: "address", required: true }
  ],
  next: () => "/ajnewname"
};
