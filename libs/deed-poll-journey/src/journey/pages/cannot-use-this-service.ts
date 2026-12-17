/**
 * `/cannot-use-this-service` — the explicit outcome for a place of birth outside every category the
 * British Nationality Act reading recognises.
 *
 * Not a captured page. Today an applicant in this position is trapped on `/ajnationality`, a radio
 * list with three options and no "none of these" that cannot describe them (spec defect D5, MIN-9).
 * Stating the eligibility position plainly is the fix.
 *
 * Continue still leads on to the derived-section page rather than ending the journey: the mapping is
 * unvalidated (see `../citizenship-derivation.ts`), so this page tells the applicant they MAY not be
 * able to use the service and lets them proceed to have a caseworker decide.
 */
import type { PageDefinition } from "../page-definition.js";

export const cannotusethisservice: PageDefinition = {
  id: "cannot-use-this-service",
  path: "/cannot-use-this-service",
  section: 4,
  // The fallback for a deep link only: the route walk gives `/dateofbirth` on the adult route and `/placeofbirth` on the
  // minor's, which never asks `/dateofbirth`.
  backLink: "/dateofbirth",
  fields: [],
  next: () => "/citizenshipsection"
};
