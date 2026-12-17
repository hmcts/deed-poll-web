/**
 * `/additionalparentdetails` — a second person with parental responsibility
 * (`.business_context/MoJ_forms/journey-map.md` §5.1).
 *
 * On the route only when `/parentsdetails` says there is more than one. As captured, it takes one
 * additional parent, with no address and no add-another loop.
 */
import type { PageDefinition } from "../page-definition.js";

export const additionalparentdetails: PageDefinition = {
  id: "additionalparentdetails",
  path: "/additionalparentdetails",
  section: 1,
  backLink: "/parentsdetails",
  fields: [
    { name: "additionalparentdetails_text_1", type: "text", required: true },
    { name: "additionalparentdetails_text_2", type: "text", required: false },
    { name: "additionalparentdetails_text_3", type: "text", required: true },
    { name: "additionalparentdetails_text_4", type: "text", required: true }
  ],
  next: () => "/minorsnewname"
};
