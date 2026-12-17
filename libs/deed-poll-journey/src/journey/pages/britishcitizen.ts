/**
 * `/britishcitizen` — is the applicant a British citizen?
 *
 * Not a captured page. Decides the section 11(1) limb, and reached only by an applicant born on or
 * before 31 December 1982 in the UK, a territory or a Commonwealth country, for whom that limb is the
 * only one in play.
 */
import { DONT_KNOW } from "../citizenship-derivation.js";
import type { PageDefinition } from "../page-definition.js";

export const britishcitizen: PageDefinition = {
  id: "britishcitizen",
  path: "/britishcitizen",
  section: 4,
  backLink: "/dateofbirth",
  fields: [
    {
      name: "britishcitizen_radios_1",
      type: "radios",
      required: true,
      options: [{ value: "Yes" }, { value: "No" }, { value: DONT_KNOW }]
    }
  ],
  next: () => "/citizenshipsection"
};
