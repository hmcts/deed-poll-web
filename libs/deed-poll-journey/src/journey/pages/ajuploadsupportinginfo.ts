/**
 * `/ajuploadsupportinginfo` — what an adult applicant must upload
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * A content page with no fields: it tells the applicant which documents to gather before the upload
 * page that follows. Adult branches only — the minor journey has its own list.
 */
import type { PageDefinition } from "../page-definition.js";

export const ajuploadsupportinginfo: PageDefinition = {
  id: "ajuploadsupportinginfo",
  path: "/ajuploadsupportinginfo",
  section: 5,
  backLink: "/citizenshipsection",
  fields: [],
  next: () => "/ajuploadsupporting"
};
