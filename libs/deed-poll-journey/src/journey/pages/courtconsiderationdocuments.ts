/**
 * `/courtconsiderationdocuments` — optional evidence for what the citizen asked the court to consider, on both routes
 * (`docs/plans/completed/20261218-citizen-court-consideration.md`, decision 7).
 *
 * Not in the captured service. On the route only when `/courtconsideration` has a reason ticked, so the upload evidence
 * gate covers its files by routing alone, and payment start deletes them at the api once the answer is changed to
 * `None`. Optional: the page counts as answered once the citizen has continued past it, with or without a file.
 */
import type { PageDefinition } from "../page-definition.js";

export const courtconsiderationdocuments: PageDefinition = {
  id: "courtconsiderationdocuments",
  path: "/courtconsiderationdocuments",
  backLink: "/courtconsideration",
  fields: [{ name: "courtconsiderationdocuments_multiupload_1", type: "multiupload", required: false }],
  next: () => "/ajconsent"
};
