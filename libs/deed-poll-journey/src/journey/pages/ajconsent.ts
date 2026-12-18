/**
 * `/ajconsent` — the declaration that the information given is true
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * Slugged "consent" but it is a truth declaration, not a consent capture (spec defect D9). The slug
 * is kept because the harness matches pages by it; what D9 asks for is that the SUMMARY can tell this
 * declaration apart from the minor journey's, which is a row label on `/check-answers` rather than
 * anything on this page.
 *
 * A single checkbox is right here, not a defect: a declaration is one statement to agree to, and the
 * parity suite exempts this page from the "checkboxes need two options" rule for that reason.
 */
import type { PageDefinition } from "../page-definition.js";

/**
 * The submitted value is the captured English sentence, in both languages.
 *
 * Values are part of the spec and are matched by the harness, so they are not translated — the Welsh
 * applicant sees Welsh because `localisePage` merges the option's `text`, which is what is rendered.
 */
export const AJCONSENT_DECLARATION = "By ticking this box, I declare that all the information provided is true and documents provided are genuine";

export const ajconsent: PageDefinition = {
  id: "ajconsent",
  path: "/ajconsent",
  // The fallback only: the route walk gives `/courtconsiderationdocuments` when the citizen passed it.
  backLink: "/courtconsideration",
  fields: [
    {
      name: "ajconsent_checkboxes_1",
      type: "checkboxes",
      required: true,
      options: [{ value: AJCONSENT_DECLARATION }]
    }
  ],
  next: () => "/submittersemailaddress"
};
