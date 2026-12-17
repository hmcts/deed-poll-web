/**
 * `/ajnationality` — which citizenship category the applicant claims
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * The first page of the shared tail. The `aj` prefix is legacy: the minor journey reaches this page
 * too, which is spec defect D6 (every hint reads "Applicant" while the subject is the minor). The
 * fork is plan 02's, so nothing here assumes the adult.
 *
 * The captured page offers only the three citizenship categories, so an applicant who is none of them
 * cannot answer truthfully and cannot get past the page — spec defect D5. **Fixed here**, with a
 * fourth option and an explicit outcome.
 *
 * An earlier version of this file deferred D5 to plan 03 on the grounds that the spec records the
 * captured page without an escape. That reasoning does not survive D5 having *passed in the
 * prototype*: leaving it out makes the rebuild worse than the thing it replaces, which is the one
 * thing a port must not be. The derived flow already had an out for an out-of-scope place of birth
 * (MIN-9, `dateofbirth.ts`); this gives the same out to an out-of-scope nationality, by the same route.
 */
import type { Answers } from "../answer-store.js";
import type { PageDefinition } from "../page-definition.js";

/** The D5 escape option. Named once so the copy files and the branch cannot drift apart. */
export const NATIONALITY_NONE_OF_THESE = "None of these";

export const ajnationality: PageDefinition = {
  id: "ajnationality",
  path: "/ajnationality",
  section: 4,
  // The fallback only. The adult route arrives from `/ajcurrentstatus`; the minor route from
  // `/minorsdateofbirthandstatus`, or from `/minorsconsentletter` when the minor is 16 or 17. The route walk
  // (`routePredecessor`) resolves which, so the Back link follows the citizen's own route.
  backLink: "/ajcurrentstatus",
  fields: [
    {
      name: "ajnationality_radios_1",
      type: "radios",
      required: true,
      options: [
        { value: "British citizen" },
        { value: "British dependent territories citizen" },
        { value: "Commonwealth citizen" },
        { value: NATIONALITY_NONE_OF_THESE }
      ]
    }
  ],
  // The captured next page is `/ajnationalityact`, which asks the applicant to pick a section of the
  // British Nationality Act 1981 unaided. NAT-1 forbids that, so the section is derived from the
  // factual questions that start here — see `../citizenship-derivation.ts`.
  //
  // "None of these" short-circuits that derivation rather than entering it: none of the three limbs
  // can produce a section for someone in no category, so carrying on would ask several more questions
  // to arrive at nothing. Same destination as an out-of-scope place of birth, deliberately — it is the
  // same answer to the same problem.
  next: (answers: Answers) => (answers.ajnationality_radios_1 === NATIONALITY_NONE_OF_THESE ? "/cannot-use-this-service" : "/naturalisation")
};
