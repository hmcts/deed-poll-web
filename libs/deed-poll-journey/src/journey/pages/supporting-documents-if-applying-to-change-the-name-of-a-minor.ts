/**
 * `/supporting-documents-if-applying-to-change-the-name-of-a-minor` — what to upload for a minor
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * A content page with no fields, the minor journey's counterpart of `/ajuploadsupportinginfo`, leading to
 * the same upload page.
 */
import type { PageDefinition } from "../page-definition.js";

export const supportingDocumentsForMinor: PageDefinition = {
  id: "supporting-documents-if-applying-to-change-the-name-of-a-minor",
  path: "/supporting-documents-if-applying-to-change-the-name-of-a-minor",
  section: 5,
  backLink: "/onbehalfofminordeclaration",
  fields: [],
  next: () => "/ajuploadsupporting"
};
