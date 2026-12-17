/**
 * `/applicantsaddress` — where the enrolled deed is posted
 * (`.business_context/MoJ_forms/journey-map.md` §4.4).
 *
 * One `address` composite, whose parts, `autocomplete` tokens and per-part requiredness are in
 * `ADDRESS_PARTS`. Nothing address-shaped is declared here, so `/legalrepresentative` and
 * `/parentsdetails` get the same six inputs and the same rules when they are built.
 */
import type { PageDefinition } from "../page-definition.js";

export const applicantsaddress: PageDefinition = {
  id: "applicantsaddress",
  path: "/applicantsaddress",
  section: 3,
  backLink: "/ajoldname",
  fields: [{ name: "applicantsaddress_address_1", type: "address", required: true }],
  next: () => "/ajcurrentstatus"
};
