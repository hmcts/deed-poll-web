/**
 * `/citizenshipsection` — the section the service worked out, shown back to the applicant.
 *
 * Not a captured page. It is what replaces `/ajnationalityact`: a derived answer must be SHOWN, never
 * silently assumed (NAT-2), with an expandable explanation of how it was reached (NAT-3).
 *
 * A content page with no fields, so pressing Continue validates trivially and moves on. An
 * undetermined section is not a blocker (NAT-6) — the applicant continues and a caseworker reviews
 * the citizenship evidence they upload on the next two pages.
 */
import type { Answers } from "../answer-store.js";
import { isMinorJourney } from "../minor-journey.js";
import type { PageDefinition } from "../page-definition.js";

export const citizenshipsection: PageDefinition = {
  id: "citizenshipsection",
  path: "/citizenshipsection",
  section: 4,
  // Reached from several pages depending on which limb applied, and on the minor route from `/placeofbirth` itself, so
  // the route walk resolves the real back link; this is only the fallback for a deep link.
  backLink: "/dateofbirth",
  fields: [],
  next: (answers: Answers) => (isMinorJourney(answers) ? "/onbehalfofminordeclaration" : "/ajuploadsupportinginfo")
};
