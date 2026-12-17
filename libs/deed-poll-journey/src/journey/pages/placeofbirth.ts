/**
 * `/placeofbirth` — the country the applicant (or, on the minor route, the minor) was born in.
 *
 * Not a captured page: place of birth is collected nowhere in the captured service, yet the section
 * derivation cannot work without it (NAT-7, MIN-7).
 *
 * A `select` over the managed country register rather than the prototype's free-text input, which is
 * the open half of NAT-7. Free text made the derivation depend on spelling, and drove the substring
 * matching that produced the Ukraine defect — see `categoriseCountry` in `../countries.ts`.
 */
import { afterBirthDetails } from "../citizenship-derivation.js";
import { countryOptions } from "../countries.js";
import { isMinorJourney } from "../minor-journey.js";
import type { PageDefinition } from "../page-definition.js";

export const placeofbirth: PageDefinition = {
  id: "placeofbirth",
  path: "/placeofbirth",
  section: 4,
  backLink: "/naturalisation",
  fields: [
    {
      name: "placeofbirth_select_1",
      type: "select",
      required: true,
      autocomplete: "country-name",
      // Values come from the register, so an answer outside it is rejected by the shared
      // allowed-values rule rather than reaching the derivation as an unrecognised country.
      options: countryOptions()
    }
  ],
  // A minor's date of birth was asked on `/minorsdateofbirthandstatus`, so the minor goes straight to whatever the
  // date and place decide; only the adult is asked `/dateofbirth` here.
  next: (answers) => (isMinorJourney(answers) ? afterBirthDetails(answers) : "/dateofbirth")
};
