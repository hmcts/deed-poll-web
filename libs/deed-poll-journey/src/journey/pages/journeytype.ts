/**
 * `/journeytype` — the first page of the service, and one of only five decision points
 * (`.business_context/MoJ_forms/journey-map.md` §4.4).
 *
 * Option VALUES are the captured strings ("Adult", "Minor"), not slugs. The conformance harness
 * posts them verbatim to assert edges E1 and E2, and `validatePage` rejects anything outside the
 * offered set, so renaming a value silently breaks the branch.
 */
import { isMinorJourney, MINOR_JOURNEY } from "../minor-journey.js";
import type { PageDefinition } from "../page-definition.js";

const FIELD = "journeytype_radios_1";

/**
 * Where the back link goes from the first page of the service.
 *
 * The captured service's header links its service name here too (§1). An external URL is correct:
 * the applicant arrived from GOV.UK guidance and there is no earlier page of ours to return to.
 */
const GUIDANCE_URL = "https://www.gov.uk/change-name-deed-poll/enrol-a-deed-poll-with-the-courts";

export const journeytype: PageDefinition = {
  id: "journeytype",
  path: "/journeytype",
  section: 1,
  backLink: GUIDANCE_URL,
  fields: [
    {
      name: FIELD,
      type: "radios",
      required: true,
      options: [{ value: "Adult" }, { value: MINOR_JOURNEY }]
    }
  ],
  next: (answers) => (isMinorJourney(answers) ? "/parentsdetails" : "/ajyourself")
};
