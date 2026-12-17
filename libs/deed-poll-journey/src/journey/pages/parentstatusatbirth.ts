/**
 * `/parentstatusatbirth` — was either parent a British citizen or settled when the applicant was born?
 *
 * Not a captured page. Decides the section 1(1) limb, and reached only by an applicant the date and
 * place of birth already make a section 1(1) candidate (MIN-8) — asking it of anyone else puts a
 * question in front of them that cannot change the answer.
 */
import { DONT_KNOW } from "../citizenship-derivation.js";
import type { PageDefinition } from "../page-definition.js";

export const parentstatusatbirth: PageDefinition = {
  id: "parentstatusatbirth",
  path: "/parentstatusatbirth",
  section: 4,
  // The fallback for a deep link only: the route walk gives `/dateofbirth` on the adult route and `/placeofbirth` on the
  // minor's, which never asks `/dateofbirth`.
  backLink: "/dateofbirth",
  fields: [
    {
      name: "parentstatusatbirth_radios_1",
      type: "radios",
      required: true,
      // "I don't know" is the honest answer for most people about their parents' immigration status
      // decades ago, so it must not block them (NAT-6, NAT-8) — it yields an undetermined section
      // and the application still submits.
      options: [{ value: "Yes" }, { value: "No" }, { value: DONT_KNOW }]
    }
  ],
  next: () => "/citizenshipsection"
};
