/**
 * `/minorsoldname` — the minor's current name, as on the birth certificate
 * (`.business_context/MoJ_forms/journey-map.md` §5.1).
 *
 * No `autocomplete`: a browser would offer the parent's stored name, not the minor's.
 */
import type { PageDefinition } from "../page-definition.js";

export const minorsoldname: PageDefinition = {
  id: "minorsoldname",
  path: "/minorsoldname",
  section: 2,
  backLink: "/minorsnewname",
  fields: [
    { name: "minorsoldname_text_1", type: "text", required: true },
    { name: "minorsoldname_text_2", type: "text", required: false },
    { name: "minorsoldname_text_3", type: "text", required: true }
  ],
  next: () => "/minorsmaritalstatus"
};
