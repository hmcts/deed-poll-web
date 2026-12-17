/**
 * `/submittersemailaddress` — where correspondence about the application is sent
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * On the legal-rep and on-behalf branches this is the SECOND email the service collects, and both
 * appear on the summary as identically labelled "Email address" rows (spec defect D10). The fields
 * themselves are fine — each carries a distinct hint — so the fix belongs on `/check-answers`, where
 * the two rows are given labels that say which is which.
 *
 * `max_length 256` is the captured rule and is also the `email` default in `FIELD_BOUNDS`; stated here
 * anyway because the spec states it, so a change to the default cannot silently move it.
 */
import type { PageDefinition } from "../page-definition.js";

export const submittersemailaddress: PageDefinition = {
  id: "submittersemailaddress",
  path: "/submittersemailaddress",
  section: 6,
  backLink: "/ajconsent",
  fields: [
    {
      name: "submittersemailaddress_email_1",
      type: "email",
      required: true,
      maxLength: 256,
      autocomplete: "email"
    }
  ],
  next: () => "/contacttelephonenumber"
};
