/**
 * `/ajuploadsupporting` — the applicant's supporting documents
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * Reached by every branch. Files are attached one at a time and the page re-renders with the running
 * list, which is how the captured service behaves and is also what makes it work without JavaScript:
 * the add-another-file affordance is a server round-trip, not a client-side multi-select.
 *
 * The limits are in `../uploads.ts` and are enforced on the server. The field is `required`, so
 * Continue with nothing attached is refused — `validatePage` counts HELD files rather than posted
 * ones, because on this page the two are never the same thing.
 */
import type { PageDefinition } from "../page-definition.js";

export const ajuploadsupporting: PageDefinition = {
  id: "ajuploadsupporting",
  path: "/ajuploadsupporting",
  section: 5,
  // Adult branches arrive from `/ajuploadsupportinginfo` and the minor journey from
  // `/supporting-documents-if-applying-to-change-the-name-of-a-minor`. The route walk
  // (`routePredecessor` in `../engine.ts`) resolves which; this is the fallback for a deep link.
  backLink: "/ajuploadsupportinginfo",
  fields: [{ name: "ajuploadsupporting_multiupload_1", type: "multiupload", required: true }],
  next: () => "/ajconsent"
};
