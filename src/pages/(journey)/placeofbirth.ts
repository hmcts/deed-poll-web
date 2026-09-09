import { countryOptionCopy } from "@hmcts/deed-poll-journey";
import { createJourneyPage } from "../../journey/journey-page.js";

// Not a captured page: place of birth is collected nowhere in the captured service, yet the section
// derivation cannot run without it (NAT-7, MIN-7).
//
// The option text is GENERATED from the country register rather than hand-typed. Two hand-written
// lists of ~200 country names would be 400 chances to mistype a key, and a mistyped key throws on
// boot — which is the right failure, but not one worth arranging 400 times.
const en = {
  title: "Which country were you born in?",
  fields: {
    placeofbirth_select_1: {
      label: "Which country were you born in?",
      legendIsPageHeading: true,
      hint: "If the country's name has changed since you were born, choose the name it has now.",
      defaultOption: "Choose a country",
      errorMessage: "Select the country you were born in",
      options: countryOptionCopy("en")
    }
  }
};

const cy = {
  title: "Ym mha wlad y cawsoch eich geni?",
  fields: {
    placeofbirth_select_1: {
      label: "Ym mha wlad y cawsoch eich geni?",
      legendIsPageHeading: true,
      hint: "Os yw enw'r wlad wedi newid ers i chi gael eich geni, dewiswch yr enw sydd ganddi bellach.",
      defaultOption: "Dewiswch wlad",
      errorMessage: "Dewiswch y wlad y cawsoch eich geni ynddi",
      options: countryOptionCopy("cy")
    }
  }
};

export const { GET, POST } = createJourneyPage("placeofbirth", { en, cy });
