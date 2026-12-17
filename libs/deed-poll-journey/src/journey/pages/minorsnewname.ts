/**
 * `/minorsnewname` — the name the minor is changing TO
 * (`.business_context/MoJ_forms/journey-map.md` §5.1).
 *
 * No `autocomplete`, for the reason `/ajnewname` gives: a browser would offer the name it has stored,
 * which here is the parent's.
 */
import type { PageDefinition } from "../page-definition.js";

export const minorsnewname: PageDefinition = {
  id: "minorsnewname",
  path: "/minorsnewname",
  section: 2,
  // The route walk gives `/additionalparentdetails` when there is a second parent; this is only the
  // fallback for a deep link.
  backLink: "/parentsdetails",
  fields: [
    { name: "minorsnewname_text_1", type: "text", required: true },
    { name: "minorsnewname_text_2", type: "text", required: false },
    { name: "minorsnewname_text_3", type: "text", required: true }
  ],
  next: () => "/minorsoldname"
};
