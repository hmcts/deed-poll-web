/**
 * `/minorsmaritalstatus` — is, or has, the minor been married or in a civil partnership?
 * (`.business_context/MoJ_forms/journey-map.md` §5.1).
 *
 * Yes is an exit, not a branch: a married minor's name cannot be changed with a minor application, so the route
 * leaves the journey for `/apply-as-an-adult`, which offers to start an adult application in its place.
 */
import { APPLY_AS_ADULT_PATH } from "../journey-paths.js";
import type { PageDefinition } from "../page-definition.js";

export const minorsmaritalstatus: PageDefinition = {
  id: "minorsmaritalstatus",
  path: "/minorsmaritalstatus",
  section: 3,
  backLink: "/minorsoldname",
  fields: [
    {
      name: "minorsmaritalstatus_radios_1",
      type: "radios",
      required: true,
      options: [{ value: "Yes" }, { value: "No" }]
    }
  ],
  next: (answers) => (answers.minorsmaritalstatus_radios_1 === "Yes" ? APPLY_AS_ADULT_PATH : "/minorsdateofbirthandstatus")
};
