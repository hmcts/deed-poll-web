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

// On the minor route the question is about the minor, not the person answering (spec defect D6), worded as
// `.business_context/MoJ_forms/minor-journey-nationality-redesign.md` §4.1 proposes. Laid over the copy above when the
// journey type is Minor; option values are untouched.
const minorEn = {
  title: "Which country was the minor born in?",
  fields: {
    placeofbirth_select_1: {
      label: "Which country was the minor born in?",
      hint: "If the country's name has changed since the minor was born, choose the name it has now.",
      errorMessage: "Select the country the minor was born in"
    }
  }
};

// TODO(welsh): English placeholders awaiting translation.
const minorCy = {
  title: "Which country was the minor born in?",
  fields: {
    placeofbirth_select_1: {
      label: "Which country was the minor born in?",
      hint: "If the country's name has changed since the minor was born, choose the name it has now.",
      errorMessage: "Select the country the minor was born in"
    }
  }
};

export const { GET, POST } = createJourneyPage("placeofbirth", { en, cy }, { minorCopy: { en: minorEn, cy: minorCy } });
